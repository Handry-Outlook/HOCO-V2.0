// HOCO archive and forecasts pages.
//  - archive.html (data-mode="archive"): every past day for the forecaster outlooks, the automatic
//    forecast and AI HOCO, as a list of map cards or a calendar.
//  - forecasts.html (data-mode="forecasts"): forecaster outlooks still ahead, and the latest automatic
//    and AI forecasts for today, tomorrow and the day after.
// Both open the same day page: the map with the lightning and radar that followed (time slider), the
// facts, every run or version issued for that day, the discussion and how the forecast verified.
import { createManualOutlook, MANUAL_CATS } from './manual-outlook.js?v=5';
import { renderPoster, POSTER_SCALE } from './forecaster-poster.js?v=13';
import { nearestPlace } from './places.js?v=1';
import { hourcastWindows, fetchJson, withLowBand, LOW_BAND } from './hourcast-windows.js?v=3';
import { fetchSeverityGeo, formatHazards, runHazards, runMaxSeverity, setSeverityUrlResolver, SEVERITY_LEVELS, severityAt, syncSeverityLayers } from './severity.js?v=9';

const $ = (id) => document.getElementById(id);
const MODE = document.body.dataset.mode || 'archive';
const TOKEN = 'pk.eyJ1IjoiaGFuZHJ5MjAxOTEwMjYiLCJhIjoiY21jYWg2eG1lMDNkYTJxczVyOWM5bW9mciJ9.bA-qxiByTB_RseY1fgU4rg';
mapboxgl.accessToken = TOKEN;

// ------------------------------------------------------------------ products, regions, colours
const PRODUCTS = {
  manual: { label: 'Forecaster outlook', short: 'Forecaster', regions: ['GB'] },
  traditional: { label: 'Automatic forecast', short: 'Automatic', prefix: 'AUTO-', series: 'automated', regions: ['England', 'Scotland', 'France', 'Germany', 'Poland', 'Baltics'] },
  ai: { label: 'AI HOCO', short: 'AI HOCO', prefix: 'AI-AUTO-', series: 'ai', regions: ['England', 'Scotland'] },
  // Hourcast: the same automatic runs, shown one hour-long window at a time (the full map draws the windows)
  hourcast: { label: 'Hourcast', short: 'Hourcast', prefix: 'AUTO-', series: 'timing', regions: ['England', 'Scotland', 'France', 'Germany', 'Poland', 'Baltics'] }
};
const REG = { England: [-10.234, 48.788, 5.471, 56.578], Scotland: [-9.4482, 55.9161, 0, 60], France: [-7.0322, 39.9218, 13.0095, 52.0203],
  Germany: [0.9558, 46.9809, 16.9409, 55.8567], Poland: [11.7142, 47.9787, 27.1252, 55.4243], Baltics: [11.6949, 52.7695, 36.4801, 63.4481], GB: [-10.234, 48.788, 5.471, 60] };
const box = (r) => { const [west, south, east, north] = REG[r]; return { west, south, east, north }; };
const regionName = (r) => r === 'GB' ? 'Great Britain' : r;
const BANDS = [[5, '#9fd8c4'], [10, '#66c2a4'], [15, '#b3e05a'], [20, '#fff200'], [30, '#ffb327'], [40, '#ff7f27'], [50, '#ff4127'], [60, '#e0182d'], [70, '#b0186b'], [80, '#8a2bbd'], [90, '#4b1fd1']];
const LEVELS = ['Low', 'Slight', 'Enhanced', 'Moderate', 'High'], LEVEL_MIN = [5, 15, 30, 45, 60];
const band = (p) => { let c = null; for (const [m, f] of BANDS) if (p >= m) c = f; return c; };
const levelOf = (p) => { let l = 0; LEVEL_MIN.forEach((m, i) => { if (p >= m) l = i + 1; }); return l; };
const ink = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#111' : '#fff'; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id, s = 17) => `<svg width="${s}" height="${s}"><use href="#${id}"/></svg>`;
const UK = { timeZone: 'Europe/London' };
const ukDay = (d) => new Intl.DateTimeFormat('en-CA', UK).format(d);
const TODAY = ukDay(new Date());
const addDay = (k, n) => { const d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayText = (k, o = {}) => new Date(k + 'T12:00:00Z').toLocaleDateString('en-GB', { ...UK, weekday: 'short', day: 'numeric', month: 'short', ...o });
const hm = (d) => d.toLocaleTimeString('en-GB', { ...UK, hour: '2-digit', minute: '2-digit' });
const when = (d) => d.toLocaleString('en-GB', { ...UK, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const relDay = (k) => k === TODAY ? 'Today' : k === addDay(TODAY, 1) ? 'Tomorrow' : k === addDay(TODAY, -1) ? 'Yesterday' : dayText(k, { weekday: 'long' }).split(' ')[0];
// a chip for a day: manual category, or level + % for the automatic products
function chipOf(product, v) {
  if (product === 'manual') { const c = MANUAL_CATS[v]; return c ? { text: c.title, color: c.color } : null; }
  if (v == null) return null;
  const l = levelOf(v);
  if (product === 'hourcast') return l ? { text: `Peak hour · ${Math.round(v)}%`, color: band(v) } : { text: 'Peak hour under 5%', color: '#cbd5e1' }; return l ? { text: `${LEVELS[l - 1]} · ${Math.round(v)}%`, color: band(v) } : { text: `Under 5%`, color: '#cbd5e1' };
}
const chipHtml = (c, id = '') => c ? `<span class="oa-chip"${id ? ` id="${id}"` : ''} style="--c:${c.color};--ci:${ink(c.color)}">${esc(c.text)}</span>` : (id ? `<span class="oa-chip" id="${id}"></span>` : '');
let toastTimer;
function toast(t) { const e = $('oaToast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.add('hidden'), 3000); }

// ------------------------------------------------------------------ data: forecaster outlooks
let listed = false;
const manual = createManualOutlook({ onChange: () => { if (listed) render(); } });
function manualDays() {
  const by = new Map();
  for (const r of manual.runs()) { if (!r.manual.day) continue; (by.get(r.manual.day) || by.set(r.manual.day, []).get(r.manual.day)).push(r); }
  for (const list of by.values()) list.sort((a, b) => a.manual.version - b.manual.version || a.createdAt - b.createdAt);
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

// ------------------------------------------------------------------ data: automatic and AI runs
// Past days' peaks: one small file built daily (scripts/day-peaks.mjs) instead of a query per day.
let peaksFile = null;
const loadPeaks = () => peaksFile ??= fetch('data/day-peaks.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : { series: {} }).catch(() => ({ series: {} }));
async function autoDays(product, region) {
  const s = (await loadPeaks()).series?.[`${region}|${PRODUCTS[product].series}`]; if (!s) return [];
  const out = []; s.v.forEach((v, i) => { if (v != null && v >= 0) out.push([addDay(s.from, i), v]); });   // -1: nothing issued that day
  return out.sort((a, b) => b[0].localeCompare(a[0]));
}
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const RUN_FIELDS = ['region', 'type', 'status', 'cancelled', 'geojsonPath', 'geojsonUrl', 'severity', 'validFrom', 'validTo', 'startTime', 'endTime', 'createdAt', 'stormHour', 'stormHourPeak'];
const val = f => f == null ? null : f.stringValue ?? f.booleanValue ?? f.timestampValue ?? (f.integerValue != null ? +f.integerValue : f.doubleValue ?? (f.mapValue ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, val(v)])) : f.arrayValue ? (f.arrayValue.values || []).map(val) : null));
const hocoTime = s => { const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(s || ''); return m ? new Date(Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5])) : null; };
const normRegion = (r) => { r = String(r || 'UK').trim(); return r === 'UK' || r.startsWith('England') ? 'England' : r.startsWith('Scotland') ? 'Scotland' : r; };
// Run ids carry the issue time: <prefix><ms>-<Region>-Day<n>-<n+1>; list them by id range, no index needed.
async function listRuns(product, fromMs, toMs) {
  const prefix = PRODUCTS[product].prefix, ref = s => ({ referenceValue: `projects/hoco-3b23e/databases/(default)/documents/hoco_requests/${s}` });
  const out = []; let after = `${prefix}${Math.round(fromMs)}`;
  for (let page = 0; page < 6; page++) {
    const res = await fetch(`${FS}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'hoco_requests' }], select: { fields: RUN_FIELDS.map(fieldPath => ({ fieldPath })) },
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN', value: ref(after) } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'LESS_THAN', value: ref(`${prefix}${Math.round(toMs)}`) } }] } },
      orderBy: [{ field: { fieldPath: '__name__' } }], limit: 1000 } }) });
    if (!res.ok) throw Error('Could not load the runs (' + res.status + ')');
    const rows = (await res.json()).filter(x => x.document);
    for (const x of rows) { const r = toRun(x.document, product); if (r) out.push(r); }
    if (rows.length < 1000) break;
    after = rows.at(-1).document.name.split('/').pop();
  }
  return out;
}
// Where a run's map is: its Storage path, else the path inside its (old, expiring) signed link
function mapPath(f, id) {
  if (f.geojsonPath) return f.geojsonPath;
  try {
    const u = new URL(f.geojsonUrl);
    if (u.hostname === 'firebasestorage.googleapis.com') return decodeURIComponent(u.pathname.split('/o/')[1] || '') || `forecasts/${id}.geojson`;
    if (u.hostname === 'storage.googleapis.com') return decodeURIComponent(u.pathname.split('/').slice(2).join('/'));
  } catch (e) { }
  return `forecasts/${id}.geojson`;
}
// a time field as a Date, whatever form it was saved in (timestamp, ISO text, "dd/mm/yyyy HH:MM"); null if unreadable
const asTime = (v) => { if (v == null || v === '') return null; const d = hocoTime(typeof v === 'string' ? v : '') || new Date(v); return isFinite(d.getTime()) ? d : null; };
// One odd document (older runs saved times differently) used to throw here and empty the whole list for
// every day around it: read each run on its own and skip the ones that can't be read.
function toRun(d, product) { try { return readRun(d, product); } catch (e) { return null; } }
function readRun(d, product) {
  const id = d.name.split('/').pop(), f = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
  // Runs before late June 2026 (before Scotland had its own) have older ids and only a map link, no map path
  const m = /^(?:AI-)?AUTO-(\d+)(?:-(.+?))?(?:-Day(\d)-\d+)?$/.exec(id); if (!m || (f.status && f.status !== 'completed') || f.cancelled === true) return null;
  if (product === 'hourcast' && f.stormHour !== true) return null;
  const made = asTime(f.createdAt) || asTime(+m[1]); if (!made) return null;
  const from = asTime(f.validFrom) || hocoTime(f.startTime), to = asTime(f.validTo) || hocoTime(f.endTime);
  const day = from ? ukDay(from) : addDay(ukDay(made), +(m[3] || 0));
  const lead = m[3] != null ? +m[3] : Math.max(0, Math.round((Date.parse(day) - Date.parse(ukDay(made))) / 864e5));
  return { id, product, region: normRegion(f.region || m[2]), lead, createdAt: made, validFrom: from || new Date(day + 'T06:00:00Z'), validTo: to || new Date(addDay(day, 1) + 'T05:59:00Z'), day, path: mapPath(f, id), hourPeak: f.stormHourPeak, severity: f.severity || null };
}
// every run made for one day (up to two days ahead), oldest first
// Runs are listed a week at a time and shared, so a page of thumbnails makes a few queries, not one per card.
const runBlocks = new Map(), BLOCK = 7 * 864e5;
function blockRuns(product, t) {
  const b = Math.floor(t / BLOCK), key = `${product}|${b}`;
  if (!runBlocks.has(key)) runBlocks.set(key, listRuns(product, b * BLOCK - 2 * 864e5 - 2 * 3600e3, (b + 1) * BLOCK + 864e5 + 2 * 3600e3)
    .catch(e => { runBlocks.delete(key); throw e; }));
  if ((b + 1) * BLOCK + 2 * 864e5 > Date.now()) setTimeout(() => runBlocks.delete(key), 5 * 60000);   // recent: new runs still arrive
  return runBlocks.get(key);
}
// Great Britain (reached from a forecaster outlook): each cycle's England and Scotland runs shown as one.
const issueMs = (r) => /AUTO-(\d+)/.exec(r.id)?.[1] || String(+r.createdAt);
function pairGB(runs) {
  // the two regions of one cycle were issued seconds apart (older runs) or at the same instant (batched runs)
  const groups = [];
  for (const r of [...runs].sort((x, y) => issueMs(x) - issueMs(y))) {
    const t = +issueMs(r), g = groups.find(g => g.lead === r.lead && Math.abs(g.t - t) < 10 * 60000 && !g.parts.some(p => p.region === r.region));
    if (g) g.parts.push(r); else groups.push({ t, lead: r.lead, parts: [r] });
  }
  return groups.map(({ parts }) => {
    parts.sort((a, b) => (a.region === 'England' ? 0 : 1) - (b.region === 'England' ? 0 : 1));
    const peaks = parts.map(p => p.hourPeak).filter(v => v != null);
    const sev = parts.map(p => p.severity).filter(s => s && runMaxSeverity({ severity: s }) >= 1).sort((a, b) => b.maxLevel - a.maxLevel);
    return { ...parts[0], parts, hourPeak: peaks.length ? Math.max(...peaks) : parts[0].hourPeak, severity: sev[0] ? { ...sev[0], hazards: [...new Set(sev.flatMap(s => runHazards({ severity: s })))], hazardMaxLevels: null } : parts[0].severity };
  });
}
const runPlace = (run) => run.parts ? run.parts.map(p => p.region).join(' & ') : regionName(run.region);
async function runsForDay(product, region, day) {
  const t1 = Date.parse(day + 'T00:00:00Z');
  const runs = await blockRuns(product, t1);
  if (region === 'GB') return pairGB(runs.filter(r => (r.region === 'England' || r.region === 'Scotland') && r.day === day)).sort((a, b) => a.createdAt - b.createdAt);
  return runs.filter(r => r.region === region && r.day === day).sort((a, b) => a.createdAt - b.createdAt);
}
// The run that represents a day: for past days the first one made on the day itself (it covers the whole
// day, so its map and verification are fair); for days still ahead the newest.
const mainRun = (runs, day) => (day < TODAY && runs.find(r => r.lead === 0)) || runs.at(-1);
// the newest cycle's run for each of the next three days
async function latestRuns(product, region) {
  const runs = (await listRuns(product, Date.now() - 10 * 3600e3, Date.now() + 3600e3)).filter(r => r.region === region);
  const byDay = new Map();
  for (const r of runs.sort((a, b) => a.createdAt - b.createdAt)) if (r.day >= TODAY) byDay.set(r.day, r);
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
}
const geos = new Map();
const riskOf = (p = {}) => { const v = parseFloat(p.risk ?? p.risk_pct ?? p.prob ?? p.probability ?? p.percent ?? p.percentage); return isFinite(v) ? Math.max(0, Math.min(100, v)) : 0; };
function autoGeo(run) {
  if (run.parts?.length > 1) return Promise.all(run.parts.map(p => autoGeo(p).catch(() => null))).then(xs => {
    const ok = xs.map((x, i) => x && { ...x, region: run.parts[i].region }).filter(Boolean); if (!ok.length) throw Error('Map unavailable');
    const pk = ok.reduce((a, x) => x.peak.risk > a.peak.risk ? x : a);
    return { g: { type: 'FeatureCollection', features: ok.flatMap(x => x.g.features).sort((a, b) => riskOf(a.properties) - riskOf(b.properties)) },
      full: { type: 'FeatureCollection', features: ok.flatMap(x => x.full.features || []) }, peak: { ...pk.peak, region: pk.region } };
  });
  if (!geos.has(run.id)) geos.set(run.id, fetch(`https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(run.path)}?alt=media`, { signal: AbortSignal.timeout?.(30000) })
    .then(r => { if (!r.ok) throw Error('Map unavailable'); return r.json(); })
    .then(g => {
      let pk = { risk: 0, lat: null, lon: null };
      for (const f of g.features || []) { const r = riskOf(f.properties); if (f.geometry?.type === 'Point' && r > pk.risk) pk = { risk: r, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }; }
      if (pk.lat == null) for (const f of g.features || []) { const r = riskOf(f.properties); if (r > pk.risk) pk = { ...pk, risk: r }; }
      const polys = (g.features || []).filter(f => f.geometry && f.geometry.type !== 'Point').sort((a, b) => riskOf(a.properties) - riskOf(b.properties));
      return { g: { type: 'FeatureCollection', features: polys }, full: g, peak: pk };
    }).catch(e => { geos.delete(run.id); throw e; }));
  return geos.get(run.id);
}

// ------------------------------------------------------------------ thumbnails (drawn here, crisp at any size)
const TW = 400, TH = 300;
const MX = lon => (lon + 180) / 360, MY = lat => { const s = Math.sin(lat * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
function projection(region, PW = TW, PH = TH) {
  if (region === 'GB' && PW === TW && PH === TH) { const z = 3.62, w = 512 * 2 ** z, x0 = MX(-3.4) * w - TW / 2, y0 = MY(54.75) * w - TH / 2; return { lon: -3.4, lat: 54.75, z, x: lo => MX(lo) * w - x0, y: la => MY(la) * w - y0 }; }
  const [we, s, e, n] = REG[region], dx = MX(e) - MX(we), dy = MY(s) - MY(n);
  const z = Math.min(Math.log2(PW / (dx * 512)), Math.log2(PH / (dy * 512))), w = 512 * 2 ** z, cx = (MX(we) + MX(e)) / 2, cy = (MY(s) + MY(n)) / 2;
  return { lon: cx * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180 / Math.PI, z, x: lo => MX(lo) * w - (cx * w - PW / 2), y: la => MY(la) * w - (cy * w - PH / 2) };
}
const bases = new Map();
function baseMap(region, PW = TW, PH = TH) {
  const key = `${region}|${PW}x${PH}`;
  if (!bases.has(key)) bases.set(key, new Promise((ok) => {
    const p = projection(region, PW, PH), img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => ok(img); img.onerror = () => ok(null);
    img.src = `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/${p.lon.toFixed(4)},${p.lat.toFixed(4)},${p.z.toFixed(2)},0/${PW}x${PH}@2x?attribution=false&logo=false&access_token=${TOKEN}`;
  }));
  return bases.get(key);
}
function paintForecast(ctx, p, g, isManual, lw = 1) {
  const path = (geom) => { const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    ctx.beginPath(); for (const poly of polys) for (const ring of poly) ring.forEach(([lo, la], i) => { const x = p.x(lo), y = p.y(la); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); };
  ctx.lineJoin = 'round';
  let severe = false;
  for (const f of g.features) {
    if (!f.geometry || f.geometry.type === 'Point') continue;
    if (isManual) { if (f.properties.feature_type === 'manual_severe') { severe = true; continue; } if (f.properties.feature_type !== 'polygon') continue; }
    const col = isManual ? f.properties.m_color : band(riskOf(f.properties)); if (!col) continue;
    path(f.geometry); ctx.globalAlpha = isManual ? 0.6 : 0.7; ctx.fillStyle = col; ctx.fill('evenodd');
    ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 0.8 * lw; ctx.stroke();
  }
  if (severe) for (const f of g.features) if (f.properties.feature_type === 'manual_severe') { path(f.geometry); ctx.strokeStyle = '#111'; ctx.lineWidth = 1.8 * lw; ctx.stroke(); }
  return severe;
}
async function drawThumb(el, region, g, isManual) {
  const base = await baseMap(region), p = projection(region), dpr = Math.min(3, Math.max(2, devicePixelRatio || 1));
  const cv = document.createElement('canvas'); cv.width = TW * dpr; cv.height = TH * dpr;
  const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
  if (base) ctx.drawImage(base, 0, 0, TW, TH); else { ctx.fillStyle = '#e9edf2'; ctx.fillRect(0, 0, TW, TH); }
  const severe = paintForecast(ctx, p, g, isManual);
  // Kept as an image, not a canvas: Safari caps the memory all canvases on a page may use (iPhone/iPad hit it
  // after ~100 thumbnails and the rest came out blank), while images it can drop and reload as you scroll.
  const blob = await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.88));
  cv.width = cv.height = 0;
  if (!blob) throw Error('thumbnail');
  const img = new Image(); img.alt = ''; img.decoding = 'async'; img.src = URL.createObjectURL(blob);
  await img.decode().catch(() => {});
  el.prepend(img); el.classList.add('ready');
  if (severe) el.querySelector('.oa-tags')?.insertAdjacentHTML('beforeend', '<span class="oa-chip sev">Severe</span>');
}
let active = 0; const waiting = [];
function nextThumb() {
  while (active < 4 && waiting.length) {
    const el = waiting.shift(); active++;
    thumbJob(el).catch(() => { if (el.dataset.tries) return el.classList.add('ready', 'none'); el.dataset.tries = '1'; setTimeout(() => { waiting.push(el); nextThumb(); }, 2500); }).finally(() => { active--; nextThumb(); });
  }
}
async function thumbJob(el) {
  const { p, day, region, run: runId } = el.dataset;
  if (p === 'manual') { const run = manual.runs().find(r => r.docId === runId); if (run) await drawThumb(el, 'GB', await manual.geo(run), true); return; }
  let run = knownRuns.get(runId);
  if (!run) { const runs = await runsForDay(p, region, day); run = mainRun(runs, day); if (!run) { el.classList.add('ready', 'none'); return; } }
  const { g, peak } = await autoGeo(run); await drawThumb(el, region, g, false);
  const sl = p === 'hourcast' ? 0 : sevLevel(run);
  if (sl >= 1 && !el.querySelector('.oa-chip.sev')) el.querySelector('.oa-tags')?.insertAdjacentHTML('beforeend', `<span class="oa-chip sev" style="background:${SEVERITY_LEVELS[sl].color};color:#fff" title="${SEVERITY_LEVELS[sl].title}">${SEVERITY_LEVELS[sl].short} severe</span>`);
  const chip = el.querySelector('.oa-tags .oa-chip'), c = chipOf(p, p === 'hourcast' ? run.hourPeak : peak.risk);   // the drawn run's own peak
  if (chip && c) { chip.textContent = c.text; chip.style.setProperty('--c', c.color); chip.style.setProperty('--ci', ink(c.color)); }
}
const thumbs = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { thumbs.unobserve(en.target); waiting.push(en.target); }
  nextThumb();
}, { rootMargin: '300px' });
const knownRuns = new Map();   // runs already loaded (forecasts page), so thumbnails don't query again

// ------------------------------------------------------------------ page state
const q = new URLSearchParams(location.search);
const st = {
  product: PRODUCTS[q.get('product')] ? q.get('product') : MODE === 'forecasts' ? 'traditional' : 'manual',
  region: q.get('region') || (() => { try { return JSON.parse(localStorage.getItem('hocoHome') || '{}').region; } catch (e) { return null; } })() || 'England',
  view: q.get('view') === 'calendar' ? 'calendar' : 'list', year: 'all', min: 1, month: null
};
if (!REG[st.region] || st.region === 'GB') st.region = 'England';
const regionFor = (p) => p === 'manual' ? 'GB' : PRODUCTS[p].regions.includes(st.region) ? st.region : PRODUCTS[p].regions[0];
function syncUrl(extra = {}) {
  const u = new URL(location.href); u.search = '';
  if (MODE === 'archive') { u.searchParams.set('product', st.product); if (st.product !== 'manual') u.searchParams.set('region', regionFor(st.product)); if (st.view === 'calendar') u.searchParams.set('view', 'calendar'); }
  else u.searchParams.set('region', st.region);
  for (const [k, v] of Object.entries(extra)) if (v != null) u.searchParams.set(k, v);
  history.replaceState(null, '', u);
}

// ------------------------------------------------------------------ archive: list and calendar
let rows = [];   // [day, value, versions?] newest first, for the chosen product and region
async function loadRows() {
  if (st.product === 'manual') rows = manualDays().map(([k, v]) => [k, v.at(-1).manual.maxRank || 0, v]);
  else rows = (await autoDays(st.product, regionFor(st.product))).filter(([k]) => k < TODAY);
}
const rowLevel = ([, v]) => st.product === 'manual' ? v : levelOf(v);
function renderFilters() {
  const r = regionFor(st.product);
  $('prods').querySelectorAll('[data-p]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.p === st.product)));
  $('aRegion').innerHTML = (st.product === 'manual' ? ['GB'] : PRODUCTS[st.product].regions).map(x => `<option value="${x}"${x === r ? ' selected' : ''}>${regionName(x)}</option>`).join('');
  $('aRegion').disabled = st.product === 'manual';
  $('aView').querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === st.view)));
  const years = [...new Set(rows.map(([k]) => k.slice(0, 4)))];
  $('aYears').innerHTML = ['all', ...years].map(y => `<button data-year="${y}" aria-pressed="${st.year === y}">${y === 'all' ? 'All years' : y}</button>`).join('');
  $('aYears').hidden = st.view === 'calendar';
  const opts = st.product === 'manual' ? [[1, 'All'], [3, 'Enhanced+'], [4, 'Moderate+']] : [[1, 'Low+'], [2, 'Slight+'], [3, 'Enhanced+'], [4, 'Moderate+']];
  if (!opts.some(([v]) => v === st.min)) st.min = 1;
  $('aMin').innerHTML = opts.map(([v, t]) => `<button data-min="${v}" aria-pressed="${st.min === v}">${t}</button>`).join('');
  $('aMin').hidden = st.view === 'calendar';
  $('pTitle').textContent = `${PRODUCTS[st.product].label}${st.product === 'manual' ? 's' : ''} · ${regionName(r)}`;
  $('pText').textContent = st.product === 'manual' ? 'Every outlook our forecaster has issued for Great Britain. Open one for its map with the lightning and radar that followed, the discussion, every version and how it verified.'
    : st.product === 'hourcast' ? `Hourcast, HOCO's hour-by-hour forecast, for every past day in ${regionName(r)}, by its busiest hour. Open one to step through its hours with the radar and lightning.`
    : `HOCO's ${st.product === 'ai' ? 'AI' : 'automatic'} forecast for every past day in ${regionName(r)}. Open one for its map with the lightning and radar, every run made for that day and how it verified.`;
}
async function render() {
  if (MODE !== 'archive') return renderForecasts();
  $('oaMain').setAttribute('aria-busy', 'true');
  await loadRows(); renderFilters(); syncUrl();
  if (st.view === 'calendar') return renderCalendar();
  const list = rows.filter(row => (st.year === 'all' || row[0].startsWith(st.year)) && rowLevel(row) >= st.min);
  $('aCount').textContent = `${list.length} day${list.length === 1 ? '' : 's'}`;
  const months = new Map();
  for (const item of list) { const m = item[0].slice(0, 7); (months.get(m) || months.set(m, []).get(m)).push(item); }
  const r = regionFor(st.product);
  let html = '';
  for (const [m, items] of months) {
    html += `<section><h2 class="oa-month">${new Date(m + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}<span>${items.length} day${items.length === 1 ? '' : 's'}</span></h2><div class="oa-grid">`;
    for (const [k, v, versions] of items) html += card({ p: st.product, day: k, region: r, value: v, run: versions?.at(-1), versions });
    html += '</div></section>';
  }
  $('oaMain').innerHTML = html || `<p class="oa-empty">${rows.length ? 'No days match these filters.' : 'Nothing in the archive for this yet.'}</p>`;
  $('oaMain').setAttribute('aria-busy', 'false');
  document.querySelectorAll('[data-thumb]').forEach(el => thumbs.observe(el));
}
function card({ p, day, region, value, run, versions, lead }) {
  const c = chipOf(p, value), n = versions?.length || 0;
  const sub = p === 'manual' ? (n > 1 ? `${n} versions · final ${hm(run.createdAt)}` : `Issued ${when(run.createdAt)}`)
    : run ? `Issued ${when(run.createdAt)}` : `${PRODUCTS[p].short} · first run of the day`;
  return `<button class="oa-card" data-open="${p}|${region}|${day}|${run ? (run.docId || run.id) : ''}" aria-label="${esc(`${dayText(day, { weekday: 'long', year: 'numeric' })}: ${c ? c.text : ''}`)}">
    <span class="oa-thumb" data-thumb data-p="${p}" data-day="${day}" data-region="${region}" data-run="${run ? esc(run.docId || run.id) : ''}"><span class="oa-tags">${chipHtml(c)}</span>${lead ? `<span class="lead">${esc(lead)}</span>` : ''}</span>
    <span class="oa-meta"><b>${dayText(day, day.slice(0, 4) === TODAY.slice(0, 4) ? {} : { year: 'numeric' })}</b><small>${esc(sub)}</small></span></button>`;
}
function renderCalendar() {
  const keys = rows.map(([k]) => k), have = new Map(rows.map(row => [row[0], row]));
  const first = keys.at(-1) || TODAY, last = keys[0] || TODAY;
  if (!st.month) st.month = last.slice(0, 7);
  const [y, mo] = st.month.split('-').map(Number), d0 = new Date(Date.UTC(y, mo - 1, 1)), days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), off = (d0.getUTCDay() + 6) % 7;
  let cells = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(x => `<span class="dow">${x}</span>`).join('') + '<span></span>'.repeat(off);
  for (let d = 1; d <= days; d++) {
    const k = `${st.month}-${String(d).padStart(2, '0')}`, row = have.get(k), c = row ? chipOf(st.product, row[1]) : null;
    const lit = row && rowLevel(row) >= 1;
    cells += row ? `<button data-open="${st.product}|${regionFor(st.product)}|${k}|${row[2] ? row[2].at(-1).docId : ''}" class="${k === TODAY ? 'today' : ''}" ${lit ? `style="background:${c.color};color:${ink(c.color)};border-color:transparent"` : ''} aria-label="${esc(dayText(k, { weekday: 'long' }) + (c ? ': ' + c.text : ''))}">${d}<small>${lit ? esc(st.product === 'manual' ? MANUAL_CATS[row[1]].short : Math.round(row[1]) + '%') : ''}</small></button>`
      : `<button disabled>${d}</button>`;
  }
  const key = st.product === 'manual' ? Object.values(MANUAL_CATS).map(c => `<span><i style="background:${c.color}"></i>${c.title}</span>`).join('')
    : LEVELS.map((l, i) => `<span><i style="background:${band(LEVEL_MIN[i])}"></i>${l} ${LEVEL_MIN[i]}%+</span>`).join('');
  $('oaMain').innerHTML = `<div class="acal"><div class="acal-head"><button class="oa-icon" id="calPrev" aria-label="Previous month" ${st.month <= first.slice(0, 7) ? 'disabled' : ''}>${icon('i-prev', 16)}</button>
    <b>${d0.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
    <button class="oa-icon" id="calNext" aria-label="Next month" ${st.month >= last.slice(0, 7) ? 'disabled' : ''}>${icon('i-next', 16)}</button></div>
    <div class="acal-grid">${cells}</div><div class="acal-key">${key}<span>Grey: quiet or nothing issued</span></div></div>`;
  const step = (n) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); st.month = d.toISOString().slice(0, 7); renderCalendar(); };
  $('calPrev').onclick = () => step(-1); $('calNext').onclick = () => step(1);
  const lit = rows.filter(([k]) => k.startsWith(st.month)).filter(r => rowLevel(r) >= 1).length;
  $('aCount').textContent = `${lit} stormy day${lit === 1 ? '' : 's'} this month`;
  $('oaMain').setAttribute('aria-busy', 'false');
}
if (MODE === 'archive') {
  $('prods').onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; st.product = b.dataset.p; st.year = 'all'; st.month = null; render(); };
  $('aRegion').onchange = () => { st.region = $('aRegion').value; st.month = null; render(); };
  $('aView').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { st.view = b.dataset.v; render(); } };
  $('aYears').onclick = (e) => { const b = e.target.closest('[data-year]'); if (b) { st.year = b.dataset.year; render(); } };
  $('aMin').onclick = (e) => { const b = e.target.closest('[data-min]'); if (b) { st.min = +b.dataset.min; render(); } };
}

// ------------------------------------------------------------------ forecasts page
async function renderForecasts() {
  syncUrl();
  const regs = PRODUCTS.traditional.regions;
  $('aRegion').innerHTML = regs.map(x => `<option value="${x}"${x === st.region ? ' selected' : ''}>${x}</option>`).join('');
  const ahead = manualDays().filter(([k]) => k >= TODAY).reverse();
  const sec = (title, sub, intro, body) => `<section class="fc-sec"><h2>${title}<small>${sub}</small></h2><p>${intro}</p>${body}</section>`;
  const mHtml = ahead.length ? `<div class="oa-grid">${ahead.map(([k, v]) => card({ p: 'manual', day: k, region: 'GB', value: v.at(-1).manual.maxRank, run: v.at(-1), versions: v, lead: relDay(k) })).join('')}</div>`
    : '<div class="fc-none">No forecaster outlook is out right now. Our forecaster issues them on thunderstorm days, mostly from spring to autumn. The automatic forecast below is always on.</div>';
  const slot = (p) => `<div class="oa-grid" id="fc-${p}"><div class="oa-loading"><span class="oa-spin"></span>Loading the latest run…</div></div>`;
  $('oaMain').innerHTML = sec('Forecaster outlooks', 'Great Britain', 'Drawn by our forecaster. Open one for the map, the discussion and every version.', mHtml)
    + sec('Automatic forecast', esc(st.region), 'HOCO blends several weather models and updates every 3 hours. These are from the latest run.', slot('traditional'))
    + (PRODUCTS.ai.regions.includes(st.region) ? sec('AI HOCO', esc(st.region) + ' · beta', 'HOCO’s machine-learning forecast, trained on years of lightning.', slot('ai')) : '')
    + sec('Hourcast', esc(st.region) + ' · beta', 'When storms are most likely, one hour at a time. Open a day to step through its hours.', slot('hourcast'));
  $('aCount').textContent = '';
  $('oaMain').setAttribute('aria-busy', 'false');
  document.querySelectorAll('[data-thumb]').forEach(el => thumbs.observe(el));
  for (const p of ['traditional', 'ai', 'hourcast']) {
    const el = $('fc-' + p); if (!el) continue;
    latestRuns(p, st.region).then(async runs => {
      if (!runs.length) { el.innerHTML = '<div class="fc-none">No run yet. Runs arrive every 3 hours.</div>'; return; }
      runs.forEach(r => knownRuns.set(r.id, r));
      const peaks = p === 'hourcast' ? runs.map(r => r.hourPeak ?? null) : await Promise.all(runs.map(r => autoGeo(r).then(x => x.peak.risk).catch(() => null)));
      el.innerHTML = runs.map((r, i) => card({ p, day: r.day, region: st.region, value: peaks[i], run: r, lead: relDay(r.day) })).join('');
      el.querySelectorAll('[data-thumb]').forEach(t => thumbs.observe(t));
    }).catch(() => { el.innerHTML = '<div class="fc-none">Could not load the latest run. Try again in a moment.</div>'; });
  }
}
if (MODE === 'forecasts') $('aRegion').onchange = () => { st.region = $('aRegion').value; try { const s = JSON.parse(localStorage.getItem('hocoHome') || '{}'); localStorage.setItem('hocoHome', JSON.stringify({ ...s, region: st.region, byUser: true })); } catch (e) { } render(); };

$('oaMain').onclick = (e) => { const b = e.target.closest('[data-open]'); if (!b) return; const [p, region, day, run] = b.dataset.open.split('|'); openDay(p, region, day, run || null); };

// ------------------------------------------------------------------ one day
function discussionHtml(text) {
  const out = [];
  for (const block of String(text || '').replace(/\r/g, '').split(/\n\s*\n/)) {
    let lines = block.split('\n').map(l => l.trim()).filter(Boolean); if (!lines.length) continue;
    const up = /^UPDATE\s*:?\s*(.*)$/i.exec(lines[0]);
    if (up) { out.push(`<p class="upd">Update${up[1] ? ' · ' + esc(up[1]) : ''}</p>`); lines = lines.slice(1); if (!lines.length) continue; }
    out.push(`<p>${lines.map(l => esc(l).replace(/^([A-Z][A-Z &]{2,24}):/, '<span class="sec">$1:</span>')).join('<br>')}</p>`);
  }
  return out.join('') || '<p class="muted">No written discussion with this outlook.</p>';
}
const EMPTY = { type: 'FeatureCollection', features: [] };
const PHONE = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })();   // phones and tablets
const D = { map: null, ready: null, p: null, region: null, day: null, run: null, versions: [], g: null, strikes: null, count: null, t0: 0, t1: 0, t: 0, playing: null, radar: null, tok: 0 };
let obs = null;
const obsHelpers = () => obs ??= import('./extras.js?v=179');
const STEP = 5 * 60000;
const FILL = ['coalesce', ['get', 'm_color'], ['step', ['to-number', ['get', 'risk'], 0], 'rgba(0,0,0,0)', ...BANDS.flat()]];
const isPoly = ['any', ['==', ['get', 'feature_type'], 'polygon'], ['all', ['!', ['has', 'feature_type']], ['!=', ['geometry-type'], 'Point']]];

function ensureMap() {
  if (D.ready) return D.ready;
  // flat (the v11 styles are a 3D globe by default) and no tilting or turning, like the full map
  D.map = new mapboxgl.Map({ container: 'oaMap', style: 'mapbox://styles/mapbox/light-v11', bounds: [[-8.6, 49.7], [2.1, 59.2]], attributionControl: false,
    preserveDrawingBuffer: true, projection: 'mercator', dragRotate: false, pitchWithRotate: false, touchPitch: false });   // preserveDrawingBuffer: Export can use "Current view"
  D.map.touchZoomRotate.disableRotation();
  D.map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
  D.map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
  D.ro ??= new ResizeObserver(() => D.map?.resize()); D.ro.observe($('oaMap'));
  placeUnderLayers();
  D.ready = new Promise(ok => D.map.on('load', () => {
    const m = D.map, label = m.getStyle().layers.find(l => l.type === 'symbol')?.id;
    m.addSource('o', { type: 'geojson', data: EMPTY });
    m.addLayer({ id: 'o-fill', type: 'fill', source: 'o', filter: isPoly, paint: { 'fill-color': FILL, 'fill-opacity': opacity() } }, label);
    m.addLayer({ id: 'o-line', type: 'line', source: 'o', filter: isPoly, layout: { 'line-join': 'round' }, paint: { 'line-color': FILL, 'line-width': 1.4, 'line-opacity': lineOpacity() } }, label);
    // coasts and borders drawn dark over the colours, as on the full map, so the land stays readable
    m.addSource('o-ref', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
    m.addLayer({ id: 'o-coast', type: 'line', source: 'o-ref', 'source-layer': 'water', layout: { 'line-join': 'round' },
      paint: { 'line-color': 'rgba(10,14,22,0.92)', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 6, 1.2, 9, 1.7] } }, label);
    m.addLayer({ id: 'o-borders', type: 'line', source: 'o-ref', 'source-layer': 'admin', filter: ['all', ['<=', ['get', 'admin_level'], 1], ['!=', ['get', 'maritime'], true], ['!=', ['get', 'maritime'], 'true']],
      layout: { 'line-join': 'round' }, paint: { 'line-color': 'rgba(10,14,22,0.92)', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1.4],   // one zoom curve (Mapbox GL 2 allows only one)
        'line-dasharray': ['match', ['get', 'admin_level'], 0, ['literal', [1, 0]], ['literal', [3, 2]]] } }, label);
    m.addLayer({ id: 'o-sev', type: 'line', source: 'o', filter: ['==', ['get', 'feature_type'], 'manual_severe'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#111111', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 2.4, 8, 4] } });
    m.on('moveend', () => { if ($('oaLayRadar').checked) drawRadar(); });
    // Hover (or tap): the chance or category there, and the severe level with its hazards where there is one
    const pop = D.pop = new mapboxgl.Popup({ closeButton: false, closeOnClick: false, offset: 10, maxWidth: '260px' });
    const probe = (e) => {
      const feats = $('oaLayOutlook').checked ? m.queryRenderedFeatures(e.point, { layers: ['o-fill'] }) : [];
      const sev = D.sev && $('oaLaySevere').checked ? severityAt(D.sev, e.lngLat.lng, e.lngLat.lat) : null;
      if (!feats.length && !sev) { pop.remove(); return; }
      let html = '';
      if (feats.length) {
        const pr = feats.reduce((a, f) => riskOf(f.properties) > riskOf(a.properties) ? f : a).properties, c = MANUAL_CATS[pr.m_rank];
        html = c ? `<b>${c.title}</b>${c.text}` : `<b>${Math.round(riskOf(pr))}%+</b>chance of lightning within 20 km`;
      }
      if (sev) html += `<span class="oa-popsev" style="--sc:${sev.color}"><b>${esc(SEVERITY_LEVELS[sev.level].title)}</b>${sev.hazards?.length ? esc(formatHazards(sev.hazards, sev.level).join(' · ')) : ''}</span>`;
      pop.setLngLat(e.lngLat).setHTML(html).addTo(m);
    };
    m.on('mousemove', probe); m.on('click', probe);
    m.getCanvas().addEventListener('mouseleave', () => pop.remove());
    ok();
  }));
  return D.ready;
}
// Forecast opacity: the slider in the layers bar, remembered on this device
const opacity = () => +$('oaOpacity').value / 100, lineOpacity = () => Math.min(1, opacity() / 0.55);
try { const v = +localStorage.getItem('hocoDayOpacity'); if (v >= 10 && v <= 100) $('oaOpacity').value = v; } catch (e) { }
$('oaOpacity').oninput = () => {
  if (D.map?.getLayer('o-fill')) { D.map.setPaintProperty('o-fill', 'fill-opacity', opacity()); D.map.setPaintProperty('o-line', 'line-opacity', lineOpacity()); }
  try { localStorage.setItem('hocoDayOpacity', $('oaOpacity').value); } catch (e) { }
};
// The zoom buttons and the "starts at" note sit under the layers bar, however tall it is (it wraps on narrow screens)
function placeUnderLayers() {
  const L = $('oaLayers'), y = L.classList.contains('hidden') ? null : (L.offsetTop + L.offsetHeight + 8) + 'px';
  $('oaFuture').style.top = y && !$('oaFuture').classList.contains('hidden') ? y : '';
  const ctrl = $('oaMap').querySelector('.mapboxgl-ctrl-top-right'); if (ctrl) ctrl.style.top = y ? `calc(${y} - 10px)` : '';
}
new ResizeObserver(() => placeUnderLayers()).observe($('oaLayers'));
new MutationObserver(() => placeUnderLayers()).observe($('oaLayers'), { attributes: true, attributeFilter: ['class'] });
// ESTOFEX-style severe levels (L1–L3) of automatic and AI runs: hatched areas over the forecast, as on the full map
setSeverityUrlResolver(async (url) => {
  try { const u = new URL(url); if (u.hostname === 'firebasestorage.googleapis.com' && u.searchParams.has('token')) return url;
    const path = u.hostname === 'firebasestorage.googleapis.com' ? decodeURIComponent(u.pathname.split('/o/')[1] || '') : decodeURIComponent(u.pathname.split('/').slice(2).join('/'));
    if (path) return `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media`; } catch (e) { }
  return url;
});
const sevLevel = (run) => run ? runMaxSeverity(run) : 0;
// the helper adds its layers only once the style reports loaded, which a busy map may not: retry when it idles
function syncSev() {
  const m = D.map; if (!m) return;
  if (m.getSource('hoco-sev') || m.isStyleLoaded()) syncSeverityLayers(m, D.sev, $('oaLaySevere').checked);
  else m.once('idle', () => { if (D.map === m) syncSeverityLayers(m, D.sev, $('oaLaySevere').checked); });
}
async function drawSeverity(run) {
  const lvl = sevLevel(run); D.sevFor = run;
  $('oaLaySevere').closest('label').classList.toggle('hidden', lvl < 1);
  D.sev = null; if (D.map?.getSource('hoco-sev')) syncSeverityLayers(D.map, null, false);
  if (lvl < 1) return;
  const geos = await Promise.all((run.parts || [run]).filter(r => sevLevel(r) >= 1).map(r => fetchSeverityGeo(r).catch(() => null)));
  if (D.sevFor !== run || !D.map) return;
  D.sev = { type: 'FeatureCollection', features: geos.flatMap(g => g?.features || []) };
  syncSev();
}
$('oaLaySevere').onchange = syncSev;
const sevKey = (lvl) => [1, 2, 3].filter(l => l <= Math.max(lvl, 1)).map(l => `<span><i class="sevk l${l}" style="--sc:${SEVERITY_LEVELS[l].color}"></i>${SEVERITY_LEVELS[l].label} severe</span>`).join('');
function setOutlookVisible() { if (!D.map) return; const v = $('oaLayOutlook').checked ? 'visible' : 'none'; ['o-fill', 'o-line', 'o-sev'].forEach(id => D.map.getLayer(id) && D.map.setLayoutProperty(id, 'visibility', v)); }
const fromOf = (r) => r.validFrom?.toDate ? r.validFrom.toDate() : r.validFrom;
const toOf = (r) => r.validTo?.toDate ? r.validTo.toDate() : r.validTo;
function setupTime() {
  D.t0 = fromOf(D.run).getTime(); D.t1 = Math.min(toOf(D.run).getTime() + 60000, Math.floor(Date.now() / STEP) * STEP);
  const sl = $('oaSlider'); sl.max = Math.max(1, Math.round((D.t1 - D.t0) / STEP)); sl.value = sl.max; D.t = D.t1;
  const mid = new Date((D.t0 + D.t1) / 2);
  $('oaTicks').innerHTML = D.t1 > D.t0 ? `<span>${hm(new Date(D.t0))}</span><span>${hm(mid)}</span><span>${hm(new Date(D.t1))}</span>` : '';
  updateTimeUi();
}
function timeVisible() { const on = D.hc ? D.hc.wins.length > 0 : ($('oaLayStrikes').checked || $('oaLayRadar').checked) && D.t1 > D.t0; $('oaTime').classList.toggle('hidden', !on); return on; }
function updateTimeUi() { $('oaTLabel').textContent = D.hc ? (D.hc.wins[D.hc.idx]?.windowLabel || '–') : D.t1 <= D.t0 ? 'Not started yet' : D.t >= D.t1 ? 'Whole period' : when(new Date(D.t)); }
const strikeText = () => D.count == null ? '' : `${D.count.toLocaleString()} strikes · newest gold`;
async function drawStrikes() {
  const m = D.map, on = $('oaLayStrikes').checked && D.t1 > D.t0;
  if (!m) return;
  if (!on) { m.getSource('strikes')?.setData(EMPTY); D.count = null; $('oaTInfo').textContent = ''; return; }
  const h = await obsHelpers(), tok = D.tok;
  if (!D.strikes) {
    $('oaTInfo').textContent = 'Loading lightning…';
    if (D.hc) {   // Hourcast: the whole run's lightning once, then just the hour shown
      const hc = D.hc, t0 = D.t0, t1 = D.t1;
      hc.all ??= h.loadStrikes(fromOf(hc.part).getTime(), Math.min(toOf(hc.part).getTime() + 60000, Date.now())).catch(() => { hc.all = null; return []; });
      const all = await hc.all; if (tok !== D.tok || D.t0 !== t0) return;
      D.strikes = all.filter(p => p.t >= t0 && p.t <= t1);
    } else { D.strikes = await h.loadStrikes(D.t0, D.t1); if (tok !== D.tok) return; }
  }
  if (m !== D.map) return;
  const g = h.strikeFeatures(D.strikes, D.t, D.t0);
  if (!m.getSource('strikes')) { m.addSource('strikes', { type: 'geojson', data: g }); m.addLayer(h.strikeLayer('strikes'), 'o-sev'); }
  else m.getSource('strikes').setData(g);
  D.count = g.features.length; $('oaTInfo').textContent = strikeText();
}
async function drawRadar() {
  const m = D.map, h = await obsHelpers();
  if (!m || m !== D.map) return;
  if (!$('oaLayRadar').checked || D.t1 <= D.t0) { if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'none'); return; }
  if (!D.radar) { D.radar = h.newRadarState('oa-radar'); D.radar.add = (coords, map, s) => h.addCanvasRadar(coords, map, s, map.getLayer('o-line') ? 'o-line' : undefined, 0.8); }
  if (m.getLayer('oa-radar')) m.setLayoutProperty('oa-radar', 'visibility', 'visible');
  await h.paintRadar(m, D.radar, Math.min(D.t, D.t1 - STEP), !!D.playing, (msg) => { $('oaTInfo').textContent = msg || strikeText(); });
}
async function redrawObs() { if (!D.run || !D.map) return; timeVisible(); await Promise.all([drawStrikes(), drawRadar()]); }
$('oaSlider').oninput = (e) => { stopPlay(); if (D.hc) return hcSelect(+e.target.value); D.t = D.t0 + +e.target.value * STEP; updateTimeUi(); redrawObs(); };
function stopPlay() { if (!D.playing) return; clearInterval(D.playing); D.playing = null; $('oaPlay').innerHTML = icon('i-play', 18); $('oaPlay').setAttribute('aria-label', 'Play'); }
$('oaPlay').onclick = () => {
  if (D.playing) return stopPlay();
  if (D.hc) {   // Hourcast: step through the hours
    if (D.hc.idx >= D.hc.wins.length - 1) hcSelect(0);
    $('oaPlay').innerHTML = icon('i-pause', 18); $('oaPlay').setAttribute('aria-label', 'Pause');
    D.playing = setInterval(() => { if (!D.hc || D.hc.idx >= D.hc.wins.length - 1) return stopPlay(); hcSelect(D.hc.idx + 1, true); }, 1400);
    return;
  }
  if (D.t >= D.t1) D.t = D.t0;
  $('oaPlay').innerHTML = icon('i-pause', 18); $('oaPlay').setAttribute('aria-label', 'Pause');
  D.playing = setInterval(() => {
    D.t = Math.min(D.t1, D.t + 3 * STEP); $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); redrawObs();
    if (D.t >= D.t1) stopPlay();
  }, 450);
};
$('oaLayOutlook').onchange = setOutlookVisible;
$('oaLayStrikes').onchange = redrawObs;
$('oaLayRadar').onchange = () => { if ($('oaLayRadar').checked && D.t >= D.t1) { D.t = D.t1 - STEP; $('oaSlider').value = Math.round((D.t - D.t0) / STEP); updateTimeUi(); } redrawObs(); };

const linkFor = (run) => run.type === 'outlook' ? new URL(`./?region=England&view=manual&outlook=${encodeURIComponent(run.docId)}`, location.href).href
  : new URL(`./?region=${encodeURIComponent(run.region)}&run=${encodeURIComponent(run.id)}${run.product === 'ai' ? '&view=ai' : run.product === 'hourcast' ? '&view=timing' : ''}`, location.href).href;
const shareUrl = () => { if (D.p === 'manual') return new URL(`archive.html?outlook=${encodeURIComponent(D.run.docId)}`, location.href).href;
  const u = new URL('archive.html', location.href); u.searchParams.set('product', D.p); if (D.p !== 'manual') u.searchParams.set('region', D.region);
  u.searchParams.set('day', D.day); u.searchParams.set('run', D.run.docId || D.run.id); return u.href; };
const leadText = (r) => r.lead === 0 ? 'same day' : r.lead === 1 ? 'the day before' : `${r.lead} days before`;

async function showVersion(run) {
  D.pop?.remove(); stopPlay(); D.run = run; D.strikes = null; D.count = null; D.tok++;
  const manualRun = D.p === 'manual', n = D.versions.length;
  syncRuns(run);
  $('oaOpen').href = linkFor(run);
  closeExport();
  if (D.p === 'hourcast') return showHourcast(run);
  D.hc = null;
  $('oaLite')?.remove(); $('oaMap').classList.remove('hidden');
  $('oaTitleNote')?.remove();
  $('oaDTitle').textContent = dayText(D.day, { weekday: 'long', month: 'long', year: 'numeric' });
  $('oaVerify').innerHTML = ''; $('oaText').innerHTML = '<p class="muted">Loading…</p>';
  if (manualRun) {
    const c = MANUAL_CATS[run.manual.maxRank];
    $('oaDChip').outerHTML = chipHtml(c ? { text: c.title, color: c.color } : { text: 'Outlook', color: '#94a3b8' }, 'oaDChip');
    $('oaDSub').textContent = `Forecaster outlook · ${n > 1 ? `version ${run.manual.version} of ${n} · ` : ''}issued ${when(run.createdAt)}`;
  } else $('oaDSub').textContent = `${PRODUCTS[D.p].label} · ${runPlace(run)} · run issued ${when(run.createdAt)} (${leadText(run)})`;
  await ensureMap(); D.map.resize();
  let g, pk = null;
  try {
    if (manualRun) { g = await manual.geo(run); D.full = g; } else { const x = await autoGeo(run); g = x.g; pk = x.peak; D.full = x.full; }
  } catch (e) { if (D.run === run) { $('oaText').innerHTML = '<p class="muted">This map could not be loaded.</p>'; } return; }
  if (D.run !== run) return;
  D.g = g;
  drawSeverity(manualRun ? null : run);
  const from = fromOf(run), to = toOf(run);
  if (manualRun) {
    const c = MANUAL_CATS[run.manual.maxRank];
    $('oaFacts').innerHTML = `<div><dt>Valid</dt><dd>${when(from)} –<br>${when(to)}</dd></div>
      <div><dt>Issued</dt><dd>${when(run.createdAt)}${n > 1 ? ` · v${run.manual.version}` : ''}</dd></div>
      ${run.manual.forecaster ? `<div><dt>Forecaster</dt><dd>${esc(run.manual.forecaster)}</dd></div>` : ''}
      ${c ? `<div><dt>Top level</dt><dd>${c.title}: ${c.text.toLowerCase()}</dd></div>` : ''}`;
    $('oaTextHead').textContent = 'Discussion';
    manual.full(run.docId).then(r => { if (D.run === run) $('oaText').innerHTML = discussionHtml(r.description); }).catch(() => {});
    if (!run.manual.posterUrl && !PHONE) setTimeout(() => { if (D.run === run) posterFor(run).catch(() => {}); }, 600);
  } else {
    const c = chipOf(D.p, pk.risk), near = pk.lat != null && pk.risk >= 5 ? nearestPlace(pk.region || run.region, pk.lat, pk.lon) : null;
    $('oaDChip').outerHTML = chipHtml(c, 'oaDChip');
    $('oaDSub').textContent = `${PRODUCTS[D.p].label} · ${runPlace(run)} · run issued ${when(run.createdAt)} (${leadText(run)})`;
    $('oaFacts').innerHTML = `<div><dt>Valid</dt><dd>${when(from)} –<br>${when(to)}</dd></div>
      <div><dt>Issued</dt><dd>${when(run.createdAt)}<br><span class="muted">${leadText(run)}${n > 1 ? ` · run ${D.versions.indexOf(run) + 1} of ${n} for this day` : ''}</span></dd></div>
      <div><dt>Highest</dt><dd>${pk.risk >= 5 ? `${Math.round(pk.risk)}% chance of lightning${near ? ` near ${esc(near)}` : ''}` : 'Under 5% everywhere: thunderstorms unlikely'}</dd></div>
      ${sevLevel(run) >= 1 ? `<div><dt>Severe</dt><dd><b style="color:${SEVERITY_LEVELS[sevLevel(run)].color}">${SEVERITY_LEVELS[sevLevel(run)].title}</b>${runHazards(run).length ? `<br><span class="muted">${esc(formatHazards(runHazards(run), sevLevel(run)).join(', '))}</span>` : ''}</dd></div>` : ''}
      <div><dt>Region</dt><dd>${runPlace(run)}</dd></div>`;
    $('oaKey').innerHTML = LEVELS.map((l, i) => `<span><i style="background:${band(LEVEL_MIN[i])}"></i>${l} ${LEVEL_MIN[i]}%+</span>`).join('') + (sevLevel(run) >= 1 ? sevKey(sevLevel(run)) : '');
    $('oaTextHead').textContent = 'About this forecast';
    $('oaText').innerHTML = `<p>${D.p === 'ai' ? 'AI HOCO is HOCO’s machine-learning forecast, trained on years of lightning observations.' : 'The automatic forecast blends several weather models with HOCO’s own weighting, every 3 hours.'}
      The colours show the chance of lightning within 20 km of a place during the period.</p>
      <p>${n > 1 ? `${n} runs were made for this day; pick another above to see how the forecast changed.` : ''}</p>`;
  }
  D.map.getSource('o').setData(g);
  const pts = g.features.filter(f => f.geometry && f.geometry.type !== 'Point').flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map(p => p[0]))).flat();
  const [w, s, e, nn] = REG[D.region];
  if (pts.length && manualRun) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); D.map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 70, bottom: 100, left: 40, right: 60 }, maxZoom: 7, duration: 0 }); }
  else D.map.fitBounds([[w, s], [e, nn]], { padding: { top: 60, bottom: 90, left: 20, right: 50 }, duration: 0 });
  if (D.radar) D.radar.key = '';
  setupTime();
  const started = fromOf(run).getTime() <= Date.now();
  $('oaLayers').classList.remove('hidden'); $('oaLayers').classList.toggle('only-fc', !started);   // before it starts: forecast and opacity only
  $('oaFuture').classList.toggle('hidden', started);
  if (!started) $('oaFuture').textContent = `Starts ${when(fromOf(run))}. Lightning and radar show here once it begins.`;
  // under the layers bar (forecast and opacity stay usable), not on top of it
  placeUnderLayers();
  redrawObs();
  renderVerifyIntro(run);
}
// Hourcast: drawn here like Automatic and AI HOCO (same map, layers, severe areas and hover), one hour-long
// window at a time; the bar under the map steps through the hours, with that hour's lightning and radar.
async function showHourcast(run) {
  const n = D.versions.length, c = chipOf('hourcast', run.hourPeak), tok = D.tok;
  // Great Britain: England and Scotland each have their own hour windows; show one at a time, switchable
  const part = run.parts ? (run.parts.find(p => p.region === D.hcRegion) || run.parts[0]) : run;
  $('oaOpen').href = linkFor(part);
  $('oaLite')?.remove(); $('oaMap').classList.remove('hidden'); $('oaTitleNote')?.remove();
  $('oaDChip').outerHTML = chipHtml(c, 'oaDChip');
  $('oaDSub').textContent = `Hourcast · ${runPlace(run)} · run issued ${when(run.createdAt)} (${leadText(run)})`;
  $('oaFuture').classList.add('hidden'); $('oaFuture').style.top = '';
  $('oaLayers').classList.remove('hidden', 'only-fc');
  $('oaFacts').innerHTML = `<div><dt>Covers</dt><dd>${when(fromOf(run))} –<br>${when(toOf(run))}</dd></div>
    <div><dt>Issued</dt><dd>${when(run.createdAt)}<br><span class="muted">${leadText(run)}${n > 1 ? ` · run ${D.versions.indexOf(run) + 1} of ${n} for this day` : ''}</span></dd></div>
    <div><dt>Peak hour</dt><dd>${run.hourPeak != null && run.hourPeak >= 5 ? `${Math.round(run.hourPeak)}% chance of lightning in the busiest hour` : 'Under 5% in every hour'}</dd></div>
    <div><dt>This hour</dt><dd id="oaHcNow">Loading…</dd></div>
    <div><dt>Region</dt><dd>${run.parts?.length > 1 ? `<span class="oa-hcreg">${run.parts.map(p => `<button data-hcreg="${esc(p.region)}" aria-pressed="${p === part}">${esc(p.region)}</button>`).join('')}</span>` : runPlace(run)}</dd></div>`;
  $('oaTextHead').textContent = 'About Hourcast';
  $('oaText').innerHTML = `<p>Hourcast splits HOCO’s automatic forecast into one-hour windows, so you can see when storms are most likely as well as where.
    Use the hour bar under the map, or press play, to step through the day. The lightning and radar shown are for that hour.</p>`;
  $('oaKey').innerHTML = LEVELS.map((l, i) => `<span><i style="background:${band(LEVEL_MIN[i])}"></i>${l} ${LEVEL_MIN[i]}%+</span>`).join('');
  $('oaVerify').innerHTML = '';
  await ensureMap(); if (tok !== D.tok) return; D.map.resize();
  const wins = await hourcastWindows(part).catch(() => []);
  if (tok !== D.tok) return;
  D.hc = { run, part, wins, idx: 0, tok: 0, all: null };
  if (!wins.length) {
    D.map.getSource('o').setData(EMPTY); drawSeverity(null); $('oaTime').classList.add('hidden');
    $('oaHcNow').textContent = 'No hour windows were saved for this run.'; return;
  }
  const sl = $('oaSlider'); sl.max = Math.max(1, wins.length - 1);
  const tk = (w) => hm(w.validFrom.toDate());
  $('oaTicks').innerHTML = `<span>${tk(wins[0])}</span><span>${tk(wins[Math.floor((wins.length - 1) / 2)])}</span><span>${tk(wins.at(-1))}</span>`;
  const [w, s2, e, nn] = REG[part.region] || REG.England;
  D.map.fitBounds([[w, s2], [e, nn]], { padding: { top: 60, bottom: 90, left: 20, right: 50 }, duration: 0 });
  // open on the hour that is happening now (today) or the first hour
  const now = Date.now(), cur = wins.findIndex(x => x.validFrom.toMillis() <= now && x.validTo.toMillis() > now);
  hcSelect(cur >= 0 ? cur : 0);
}
// each hour that has started links to its Nowcast: same hour, same Hourcast run as the base (radar goes back about a year)
const nowLink = (w, part) => { const t = w.validFrom.toMillis(), now = Date.now(); if (t > now || t < now - 360 * 864e5) return ''; const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map(x => [x.type, x.value])), past = w.validTo.toMillis() <= now;
  return `<br><a href="map.html?${new URLSearchParams({ view: 'nowcast', region: part.region, ...(past ? { t: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`, run: part.id } : {}) })}">${past ? `Nowcast from ${p.hour}:${p.minute}` : 'Live Nowcast'} (beta)</a>`; };
async function hcSelect(i, playing = false) {
  const hc = D.hc; if (!hc || !hc.wins[i]) return;
  if (!playing) stopPlay();
  hc.idx = i; const w = hc.wins[i], my = ++hc.tok; D.pop?.remove();
  $('oaSlider').value = i; updateTimeUi();
  D.t0 = w.validFrom.toMillis(); D.t1 = Math.min(w.validTo.toMillis(), Math.floor(Date.now() / STEP) * STEP); D.t = D.t1; D.strikes = null; D.count = null;
  let g;
  try { g = withLowBand(await fetchJson(w.geojsonUrl)); } catch (e) { if (D.hc === hc && my === hc.tok) $('oaHcNow').textContent = 'This hour’s map could not be loaded.'; return; }
  if (D.hc !== hc || my !== hc.tok || !D.map) return;
  const polys = (g.features || []).filter(f => f.geometry && f.geometry.type !== 'Point').sort((a, b) => riskOf(a.properties) - riskOf(b.properties));
  D.g = { type: 'FeatureCollection', features: polys }; D.full = g; D.verifyRegion = hc.part.region;
  D.map.getSource('o').setData(D.g); setOutlookVisible();
  drawSeverity(w);
  let pk = 0; for (const f of g.features || []) pk = Math.max(pk, riskOf(f.properties));
  const sl = sevLevel(w);
  $('oaHcNow').innerHTML = `${esc(w.windowValidity)}<br><span class="muted">${pk >= 1 ? `${Math.round(pk)}% chance of lightning in this hour at most` : 'Under 1% everywhere'}${sl >= 1 ? ` · <b style="color:${SEVERITY_LEVELS[sl].color}">${SEVERITY_LEVELS[sl].label} severe</b>` : ''}</span>${nowLink(w, hc.part)}`;
  $('oaKey').innerHTML = `<span><i style="background:${LOW_BAND.fill}"></i>This hour 1–5%</span>` + LEVELS.map((l, j) => `<span><i style="background:${band(LEVEL_MIN[j])}"></i>${l} ${LEVEL_MIN[j]}%+</span>`).join('') + (sl >= 1 ? sevKey(sl) : '');
  placeUnderLayers(); redrawObs();
  if (!playing) renderVerifyIntro(w);
}
function pickHourcastRegion(r) { if (D.p !== 'hourcast' || !D.run?.parts?.some(p => p.region === r) || D.hcRegion === r) return; D.hcRegion = r; showHourcast(D.run); }
$('oaFacts').addEventListener('click', (e) => { const b = e.target.closest('[data-hcreg]'); if (b) pickHourcastRegion(b.dataset.hcreg); });
let listY = 0;
async function openDay(p, region, day, runId) {
  D.p = p; D.region = p === 'manual' ? 'GB' : region; D.day = day; D.hc = null;
  // sit right under the site bar, whatever its height (on iPhones it grows by the status-bar area)
  if (!document.documentElement.classList.contains('oa-lock')) listY = scrollY;
  scrollTo(0, 0);
  const nav = document.querySelector('nav.site'); if (nav) document.documentElement.style.setProperty('--navb', nav.getBoundingClientRect().bottom + 'px');
  document.documentElement.classList.add('oa-lock');   // the page behind must not scroll (iPhone scrolls it otherwise)
  document.body.classList.add('oa-detail-open'); $('oaDetail').classList.remove('hidden');
  $('oaDTitle').textContent = dayText(day, { weekday: 'long', month: 'long', year: 'numeric' });
  $('oaDSub').textContent = 'Loading…'; $('oaVersions').innerHTML = ''; renderSwitch(); $('oaFacts').innerHTML = ''; $('oaVerify').innerHTML = ''; $('oaText').innerHTML = '';
  $('oaKey').innerHTML = p === 'manual' ? Object.values(MANUAL_CATS).map(c => `<span><i style="background:${c.color}"></i>${c.title}</span>`).join('') + '<span><i class="sev"></i>Severe</span>'
    : LEVELS.map((l, i) => `<span><i style="background:${band(LEVEL_MIN[i])}"></i>${l} ${LEVEL_MIN[i]}%+</span>`).join('');
  syncUrl({ product: MODE === 'forecasts' ? p : null, day, run: runId });
  $('oaBack').focus();
  let versions;
  if (p === 'manual') { await manual.loadList(); versions = manualDays().find(([d]) => d === day)?.[1] || []; }
  else { try { versions = await runsForDay(p, region, day); } catch (e) { versions = []; } }
  if (D.day !== day || D.p !== p) return;
  D.versions = versions;
  renderSwitch();
  if (!versions.length) {
    $('oaDSub').textContent = `No ${p === 'traditional' ? PRODUCTS[p].label.toLowerCase() : PRODUCTS[p].label} was issued for this day.`; $('oaVersions').innerHTML = '';
    stopPlay(); D.run = null; $('oaLite')?.remove(); $('oaMap').classList.remove('hidden');
    if (D.map?.getSource('o')) { D.map.getSource('o').setData(EMPTY); D.map.getSource('strikes')?.setData(EMPTY); if (D.map.getLayer('oa-radar')) D.map.setLayoutProperty('oa-radar', 'visibility', 'none'); }
    $('oaLayers').classList.add('hidden'); $('oaTime').classList.add('hidden'); $('oaFuture').style.top = '';
    $('oaFuture').textContent = p === 'hourcast' ? 'Hourcast started in November 2026, so there is none for this day.' : 'Nothing was issued for this day.'; $('oaFuture').classList.remove('hidden');
    $('oaDChip').outerHTML = chipHtml(null, 'oaDChip');
    return;
  }
  renderRuns();
  const run = versions.find(r => (r.docId || r.id) === runId) || (p === 'manual' ? versions.at(-1) : mainRun(versions, day));
  showVersion(run);
}
function closeDetail() {
  stopPlay(); D.run = null; D.day = null; document.body.classList.remove('oa-detail-open'); $('oaDetail').classList.add('hidden');
  document.documentElement.classList.remove('oa-lock');
  scrollTo(0, listY);   // back where the list was
  syncUrl();
}
$('oaVersions').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) showVersion(D.versions.find(r => (r.docId || r.id) === b.dataset.id)); };

// Same day, another forecast: the forecaster outlook (if one was issued), the automatic forecast, AI HOCO.
function autoRegionFor(p) { const want = D.p === 'manual' ? st.region : D.region; return PRODUCTS[p].regions.includes(want) ? want : PRODUCTS[p].regions[0]; }
function renderSwitch() {
  const mv = manualDays().find(([d]) => d === D.day)?.[1], mc = mv ? MANUAL_CATS[mv.at(-1).manual.maxRank] : null;
  const aiOk = D.p === 'manual' || D.region === 'GB' ? true : PRODUCTS.ai.regions.includes(D.region);
  const items = [
    ['manual', 'Forecaster', !!mv, mv ? '' : 'No forecaster outlook for this day', mc ? `<i style="background:${mc.color}"></i>` : ''],
    ['traditional', 'Automatic', true, '', ''],
    ['ai', 'AI HOCO', aiOk, aiOk ? '' : `AI HOCO covers England and Scotland only`, ''],
    ['hourcast', 'Hourcast', true, '', '']
  ];
  $('oaSwitch').innerHTML = '<span class="lbl">This day</span>' + items.map(([p, t, ok, why, dot]) =>
    `<button data-sw="${p}" aria-pressed="${p === D.p}" ${ok ? '' : `disabled title="${esc(why)}"`}>${dot}${t}${p === 'manual' && !mv ? '<small>none</small>' : ''}</button>`).join('');
}
$('oaSwitch').onclick = (e) => { const b = e.target.closest('[data-sw]'); if (!b || b.disabled || b.dataset.sw === D.p) return;
  const p = b.dataset.sw; openDay(p, p === 'manual' || D.region === 'GB' ? 'GB' : autoRegionFor(p), D.day, null); };   // from the forecaster outlook: England and Scotland together

// Runs: chips for a handful of forecaster versions, otherwise a slider with the lead days marked under it.
const LEAD = { 2: ['2 days before', '#94a3b8', '2 days'], 1: ['Day before', '#60a5fa', 'Day before'], 0: ['On the day', '#2c6092', 'On day'] };
let runTimer = 0;
function renderRuns() {
  const v = D.versions, n = v.length;
  if (n <= 1) { $('oaVersions').innerHTML = ''; $('oaVersions').classList.remove('slide'); return; }
  if (D.p === 'manual' && n <= 6) {
    $('oaVersions').classList.remove('slide');
    $('oaVersions').innerHTML = '<span class="lbl">Versions</span>' + v.map(r => `<button data-id="${esc(r.docId)}" aria-pressed="false"><i style="background:${MANUAL_CATS[r.manual.maxRank]?.color || '#94a3b8'}"></i>v${r.manual.version}<small>${hm(r.createdAt)}</small></button>`).join('');
    return;
  }
  const groups = []; for (const r of v) { const k = D.p === 'manual' ? 'v' : r.lead; if (groups.at(-1)?.k === k) groups.at(-1).n++; else groups.push({ k, n: 1 }); }
  $('oaVersions').classList.add('slide');
  $('oaVersions').innerHTML = `<span class="lbl">${D.p === 'manual' ? 'Versions' : 'Runs'}</span>
    <button class="oa-icon" id="rsPrev" aria-label="Earlier run">${icon('i-prev', 15)}</button>
    <div class="rs-wrap"><input type="range" id="rsRange" min="0" max="${n - 1}" step="1" aria-label="Run">
      <div class="rs-leads">${groups.map(g => { const [t, c, sh] = LEAD[g.k] || ['Versions', '#2c6092', 'Versions']; return `<span style="flex:${g.n};--c:${c}" title="${t}">${g.n > 1 || groups.length === 1 ? `<em class="l">${t}</em><em class="s">${sh}</em>` : ''}</span>`; }).join('')}</div></div>
    <button class="oa-icon" id="rsNext" aria-label="Later run">${icon('i-next', 15)}</button>
    <div class="rs-read"><b id="rsTime">–</b><small id="rsSub"></small></div>`;
  const pick = (i, now) => { i = Math.max(0, Math.min(n - 1, i)); $('rsRange').value = i; readout(v[i]); clearTimeout(runTimer);
    if (now) showVersion(v[i]); else runTimer = setTimeout(() => showVersion(v[i]), 250); };
  $('rsRange').oninput = () => readout(v[+$('rsRange').value]);
  $('rsRange').onchange = () => pick(+$('rsRange').value, true);
  $('rsPrev').onclick = () => pick(v.indexOf(D.run) - 1);
  $('rsNext').onclick = () => pick(v.indexOf(D.run) + 1);
}
function readout(r) {
  if (!$('rsTime') || !r) return;
  const i = D.versions.indexOf(r);
  $('rsTime').textContent = `${dayText(ukDay(r.createdAt)).split(' ')[0].replace(',', '')} ${hm(r.createdAt)}`;
  $('rsSub').textContent = D.p === 'manual' ? `version ${r.manual.version} of ${D.versions.length}` : `run ${i + 1} of ${D.versions.length} · ${leadText(r)}`;
}
function syncRuns(run) {
  $('oaVersions').querySelectorAll('[data-id]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === (run.docId || run.id))));
  if ($('rsRange')) { const i = D.versions.indexOf(run); $('rsRange').value = i; $('rsPrev').disabled = i <= 0; $('rsNext').disabled = i >= D.versions.length - 1; readout(run); }
}

// ------------------------------------------------------------------ export
// The full HOCO map's own Export window (same images, GIF, video, KML, poster), shown over this page:
// the map loads this run in a hidden frame and opens only that window.
let xwrap = null;
// The Export window is a whole second map, so while it is open this page lets go of its own map
// (two maps and a day of lightning at once is more than many phones can hold) and rebuilds it afterwards.
let parked = null;
function parkMap() {
  stopPlay(); D.tok++;
  if (!D.map) return;
  parked = { run: D.run, center: D.map.getCenter(), zoom: D.map.getZoom() };
  try { D.map.remove(); } catch (e) { }
  D.map = null; D.ready = null; D.radar = null;
}
async function unparkMap() {
  const p = parked; parked = null;
  if (!p || D.run !== p.run) return;
  await ensureMap(); if (D.run !== p.run || !D.map) return;
  D.map.jumpTo({ center: p.center, zoom: p.zoom }); D.map.resize();
  if (D.g) D.map.getSource('o').setData(D.g);
  if (D.sev) syncSev();
  setOutlookVisible(); redrawObs();
}
function closeExport() { if (xwrap) { xwrap.remove(); xwrap = null; unparkMap(); } }
// Forecaster, Automatic and AI HOCO: the full map's Export window runs right here, on this page's own data
// (no second map loading behind it). Hourcast still uses the full map, which draws its hour windows.
let dayExp = null, exportPool = [];
const fullRun = (r) => ({ ...r, type: r.product === 'ai' ? 'ai' : 'automated', status: 'completed',
  geojsonUrl: `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(r.path)}?alt=media` });
const exportGeo = (r) => r.type === 'outlook' ? manual.geo(r) : autoGeo(r).then(x => x.full);
async function openExport() {
  if (!D.run || xwrap) return;
  const btn = $('oaExportBtn'); btn.disabled = true; stopPlay();
  try {
    dayExp ??= import('./day-export.js?v=50').then(m => m.createDayExport({ map: () => D.map, geo: exportGeo, pool: () => exportPool, sevGeo: () => D.sev, MANUAL_CATS, toast }));
    const hc = D.p === 'hourcast';
    const api = await dayExp, run = D.run.parts ? (hc && D.run.parts.find(p => p.region === D.hcRegion)) || D.run.parts[0] : D.run;
    const asFull = (r) => hc ? { ...fullRun(r), stormHour: true } : fullRun(r);
    exportPool = D.p === 'manual' ? [] : (await blockRuns(D.p, Date.parse(D.day + 'T00:00:00Z')).catch(() => [])).filter(r => r.id !== run.id).map(asFull);
    // Hourcast: the hour shown on the map above (its address carries the window)
    const win = hc && D.hc?.wins[D.hc.idx] ? D.hc.wins[D.hc.idx].validFrom.toDate().toISOString() : null;
    await api.open(D.p === 'manual' ? run : asFull(run), { day: run.lead || 0, window: win, hourcast: hc });
  } catch (e) { console.error(e); toast('Could not open the export'); dayExp = null; }
  finally { btn.disabled = false; }
}
function openExportFrame() {
  const u = new URL(linkFor(D.run));
  if (D.p === 'manual') u.searchParams.set('view', 'manual');
  ['embed', 'xonly', 'export'].forEach(k => u.searchParams.set(k, '1')); u.searchParams.set('theme', 'light');
  // phones and tablets: the Export window as its own page (Back returns here), so only one map is ever loaded
  if (PHONE) { stopPlay(); location.href = u.href; return; }
  parkMap();
  xwrap = document.createElement('div'); xwrap.className = 'oa-xwrap';
  xwrap.innerHTML = `<div class="oa-xload"><span class="oa-spin"></span>Opening the export…<button class="oa-icon" aria-label="Cancel">${icon('i-x', 16)}</button></div><iframe title="Export" src="${esc(u.href)}"></iframe>`;
  xwrap.querySelector('button').onclick = closeExport;
  document.body.append(xwrap);
}
$('oaExportBtn').onclick = openExport;
addEventListener('message', (e) => {
  if (!xwrap || e.origin !== location.origin || e.source !== xwrap.querySelector('iframe').contentWindow) return;
  if (e.data?.hoco === 'xready') xwrap.classList.add('ready');
  if (e.data?.hoco === 'xclose') { if (e.data.failed) toast('Could not open the export'); closeExport(); }
});
$('oaBack').onclick = closeDetail;

// ------------------------------------------------------------------ how it verified (on request: it downloads a day of lightning)
function renderVerifyIntro(run) {
  const end = toOf(run).getTime();
  if (Date.now() < end + 20 * 60000) { $('oaVerify').innerHTML = `<p class="note">This can be checked once the period ends (${when(new Date(end))}) and the lightning has come in.</p>`; return; }
  $('oaVerify').innerHTML = `<button class="avbtn" id="avGo">${icon('i-bolt', 16)}Check against the lightning</button><p class="note">Compares the map with every strike seen during the period.</p>`;
  $('avGo').onclick = () => verify(run);
}
async function verify(run) {
  $('oaVerify').innerHTML = '<p class="note"><span class="oa-spin" style="display:inline-block;vertical-align:-4px;margin-right:8px"></span>Loading the lightning and checking…</p>';
  try {
    const v = await import('./run-verification.js?v=9');
    const { points } = await v.loadObservations(fromOf(run).getTime(), toOf(run).getTime() + 60000);
    if (D.run !== run) return;
    const region = box(D.hc ? D.verifyRegion : D.region);
    if (D.p === 'manual') {
      const s = v.verifyOutlook(D.full, region, points);
      const pc = (x) => x == null ? '–' : Math.round(x * 100) + '%';
      const vd = s.captured == null ? ['good', 'Quiet day'] : s.captured >= 0.7 ? ['good', 'Lightning mostly inside'] : s.captured >= 0.45 ? ['high', 'Lightning partly inside'] : ['low', 'Lightning mostly missed'];
      $('oaVerify').innerHTML = `<span class="verdict ${vd[0]}">${vd[1]}</span>
        <div class="stats"><div><b>${pc(s.captured)}</b><small>of the lightning fell inside the outlook</small></div><div><b>${pc(s.capturedSlight)}</b><small>inside Slight or higher</small></div></div>
        <table>${[1, 2, 3, 4, 5].filter(i => s.cats[i].cells).map(i => `<tr><td><i style="background:${MANUAL_CATS[i].color}"></i>${MANUAL_CATS[i].title} area</td><td>${pc(s.cats[i].rate)} saw lightning</td></tr>`).join('')}
        <tr><td><i style="background:#e2e8f0"></i>Outside the outlook</td><td>${pc(s.cats[0].rate)} saw lightning</td></tr></table>`;
    } else {
      const s = v.verifyMap(D.full, region, points), f = s.forecast * 100, o = s.observed * 100;
      const ratio = o > 0.5 ? f / o : null;
      const verdict = o < 0.5 && f < 3 ? ['good', 'Quiet, as forecast'] : o < 0.5 ? ['high', 'Too high: little lightning'] : ratio > 1.6 ? ['high', 'Too high'] : ratio < 0.6 ? ['low', 'Too low'] : ['good', 'About right'];
      $('oaVerify').innerHTML = `<span class="verdict ${verdict[0]}">${verdict[1]}</span>
        <div class="stats"><div><b>${f < 1 && f > 0 ? '<1' : Math.round(f)}%</b><small>average chance HOCO gave across ${esc(regionName(D.hc ? D.verifyRegion : D.region))}</small></div><div><b>${o < 1 && o > 0 ? '<1' : Math.round(o)}%</b><small>of ${esc(regionName(D.hc ? D.verifyRegion : D.region))} actually saw lightning within 20 km</small></div></div>
        <p class="note">Brier score ${s.brier.toFixed(3)} (0 is perfect). Only the area with lightning detection is counted.</p>`;
    }
  } catch (e) { if (D.run === run) $('oaVerify').innerHTML = `<p class="note">Could not check this one: ${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ poster (forecaster outlooks)
const posters = new Map();
let posterStrikes = false;
async function strikesFor(run) {
  const h = await obsHelpers(), t0 = fromOf(run).getTime(), t1 = Math.min(toOf(run).getTime(), Date.now());
  const list = t1 > t0 ? (await h.loadStrikes(t0, t1 + 60000)).filter(p => p.t >= t0 && p.t <= t1) : [];
  return { geo: h.strikeFeatures(list, t1, t0), layer: h.strikeLayer('pst'), classes: h.STRIKE_CLASSES, from: t0, to: t1 };
}
function posterFor(run, withStrikes = posterStrikes) {
  const key = run.id + (withStrikes ? '|L' : '');
  if (!posters.has(key)) posters.set(key, Promise.all([manual.geo(run), withStrikes ? strikesFor(run) : null]).then(([g, lightning]) => renderPoster({
    mapboxgl, cats: MANUAL_CATS, validFrom: fromOf(run), validTo: toOf(run), issuedAt: run.createdAt, version: run.manual.version, scale: POSTER_SCALE, lightning,
    geo: { features: g.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { rank: f.properties.feature_type === 'manual_severe' ? 0 : f.properties.m_rank } })) }
  })).catch(e => { posters.delete(key); throw e; }));
  return posters.get(key);
}
const savedPoster = (run) => !posterStrikes && run.manual.posterUrl;
const posterBlob = (run) => savedPoster(run) ? fetch(run.manual.posterUrl).then(r => { if (!r.ok) throw Error('Poster unavailable'); return r.blob(); })
  : posterFor(run).then(c => new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(Error('Could not encode the poster')), 'image/png')));
async function showPoster() {
  const run = D.run; if (!run || D.p !== 'manual') return;
  $('oaPTitle').textContent = `${dayText(run.manual.day, { year: 'numeric' })} · poster${D.versions.length > 1 ? ` (v${run.manual.version})` : ''}`;
  $('oaPosterView').classList.remove('hidden'); $('oaPClose').focus();
  $('oaPoster').innerHTML = `<div class="oa-loading"><span class="oa-spin"></span>${posterStrikes ? 'Loading the lightning and drawing the poster…' : 'Drawing the poster…'}</div>`;
  try {
    if (savedPoster(run)) { $('oaPoster').innerHTML = `<img src="${esc(run.manual.posterUrl)}" alt="Poster for ${esc(dayText(run.manual.day, { year: 'numeric' }))}">`; return; }
    const c = await posterFor(run); if (D.run !== run) return;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Poster for ${dayText(run.manual.day, { year: 'numeric' })}`);
    $('oaPoster').replaceChildren(c);
  } catch (e) { $('oaPoster').innerHTML = `<p class="oa-empty">Could not draw the poster (${esc(e.message)}).</p>`; }
}
$('oaPStrikes').onclick = () => { posterStrikes = !posterStrikes; $('oaPStrikes').setAttribute('aria-pressed', String(posterStrikes)); if (D.run) showPoster(); };
const closePoster = () => $('oaPosterView').classList.add('hidden');
$('oaPClose').onclick = closePoster;
$('oaPosterView').onclick = (e) => { if (e.target === $('oaPosterView')) closePoster(); };
$('oaDownload').onclick = async () => {
  const run = D.run; if (!run) return;
  const btn = $('oaDownload'); btn.disabled = true;
  try {
    const a = document.createElement('a'); a.download = `ManualHOCO-${run.manual.day}-v${run.manual.version}-poster${posterStrikes ? '-lightning' : ''}.png`;
    a.href = URL.createObjectURL(await posterBlob(run)); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { toast('Could not prepare the poster'); } finally { btn.disabled = false; }
};
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (xwrap) closeExport(); else if (!$('oaPosterView').classList.contains('hidden')) closePoster(); else if (D.run || D.day) closeDetail();
});
$('oaShare').onclick = async () => {
  if (!D.run) return;
  const url = shareUrl(), c = D.p === 'manual' ? MANUAL_CATS[D.run.manual.maxRank] : null;
  const text = `HOCO ${PRODUCTS[D.p].label.toLowerCase()} · ${c ? c.title + ' · ' : ''}${dayText(D.day)}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'HOCO', text, url }); } catch (e) { /* cancelled */ } }
  else { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); } }
};

// ------------------------------------------------------------------ start
(async () => {
  await manual.loadList().catch(() => {}); listed = true;
  await render();
  // ?outlook=<id>: one forecaster outlook by its id (links from the old Thunderstorms site and from Share)
  const oid = q.get('outlook');
  if (oid) {
    const run = manual.runs().find(r => r.docId === oid);
    let d = run?.manual.day;
    if (!d) try { const r = await manual.full(oid); const f = Date.parse(r.validFrom + 'Z'); if (isFinite(f)) d = new Date(f + 6 * 3600e3).toISOString().slice(0, 10); } catch (e) { }
    if (d) { st.product = 'manual'; openDay('manual', 'GB', d, oid); } else toast('That outlook could not be found');
    return;
  }
  const day = q.get('day');
  if (day) { const p = PRODUCTS[q.get('product')] ? q.get('product') : st.product; openDay(p, q.get('region') === 'GB' ? 'GB' : regionFor(p), day, q.get('run')); }
})();
addEventListener('resize', () => { const nav = document.querySelector('nav.site'); if (nav && document.body.classList.contains('oa-detail-open')) document.documentElement.style.setProperty('--navb', Math.max(0, nav.getBoundingClientRect().bottom) + 'px'); });
