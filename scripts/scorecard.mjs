// Builds v3/data/scorecard.json: how well HOCO's forecasts matched observed lightning, per region and lead,
// for the last DAYS validity days. Uses the same verification as the site's Verify button
// (v3/run-verification.js) and only public data: run documents, their maps and UKWX Europe lightning.
// Incremental: runs already scored are kept from the previous file.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'v3/data/scorecard.json');
const DAYS = 90;
const HOUR = 3600e3, DAY = 24 * HOUR;
const BASE = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const REGIONS = {
  England: { west: -10.234, south: 48.788, east: 5.471, north: 56.578 },
  Scotland: { west: -9.4482, south: 55.9161, east: 0, north: 60 },
  France: { west: -7.0322, south: 39.9218, east: 13.0095, north: 52.0203 },
  Germany: { west: 0.9558, south: 46.9809, east: 16.9409, north: 55.8567 },
  Poland: { west: 11.7142, south: 47.9787, east: 27.1252, north: 55.4243 },
  Baltics: { west: 11.6949, south: 52.7695, east: 36.4801, north: 63.4481 },
};
// Which run represents each forecast: the one issued nearest to these hours before the window starts.
const LEAD = { day0: -1 * HOUR, day1: 23 * HOUR, day2: 47 * HOUR };
const BUCKET = { 'Day0-1': 'day0', 'Day1-2': 'day1', 'Day2-3': 'day2' };

// UKWX day files are reused by many runs: cache them for this process.
const realFetch = globalThis.fetch;
const memo = new Map();
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (!u.includes('/lightning/archive/')) return realFetch(url, opts);
  if (!memo.has(u)) memo.set(u, realFetch(u).then(async r => ({ ok: r.ok, status: r.status, body: r.ok ? await r.text() : '' })));
  const r = await memo.get(u);
  return { ok: r.ok, status: r.status, json: async () => JSON.parse(r.body), text: async () => r.body };
};
const { loadObservations, verifyMap } = await import(path.join(ROOT, 'v3/run-verification.js'));

const val = f => f == null ? null : f.stringValue ?? f.booleanValue ?? (f.timestampValue ? Date.parse(f.timestampValue) : null)
  ?? (f.integerValue != null ? +f.integerValue : f.doubleValue ?? null);
// "DD/MM/YYYY HH:MM" (UTC) as used by runs made before validFrom/validTo existed
const hocoTime = s => { const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(s || ''); return m ? Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5]) : null; };
const docOf = d => {
  const o = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)]));
  o.validFrom ??= hocoTime(o.startTime);
  o.validTo ??= hocoTime(o.endTime);
  return o;
};
const r5 = x => x == null ? null : Math.round(x * 1e5) / 1e5;

async function listRuns(fromMs, toMs) {
  const ref = ms => ({ referenceValue: `projects/hoco-3b23e/databases/(default)/documents/hoco_requests/AUTO-${ms}` });
  const out = [];
  let after = fromMs;
  for (;;) {
    const body = { structuredQuery: {
      from: [{ collectionId: 'hoco_requests' }],
      select: { fields: ['id', 'region', 'type', 'geojsonUrl', 'geojsonPath', 'validFrom', 'validTo', 'startTime', 'endTime', 'aiRunId', 'status'].map(fieldPath => ({ fieldPath })) },
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN', value: ref(after) } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'LESS_THAN', value: ref(toMs) } }] } },
      orderBy: [{ field: { fieldPath: '__name__' } }], limit: 1000 } };
    const res = await realFetch(`${BASE}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw Error(`Run list failed: ${res.status} ${await res.text()}`);
    const rows = (await res.json()).filter(x => x.document).map(x => docOf(x.document));
    out.push(...rows);
    if (rows.length < 1000) break;
    after = rows.at(-1).id.slice(5);   // continue after the last id (AUTO-<ms>-...)
  }
  return out;
}

async function aiDoc(id) {
  const res = await realFetch(`${BASE}/hoco_requests/${encodeURIComponent(id)}`);
  return res.ok ? docOf(await res.json()) : null;
}

// The stored geojsonUrl is a signed link that expires after 7 days; read the file by its Storage path instead
// (the same way the site does), which works for any age.
function mapUrl(run) {
  let p = run.geojsonPath;
  if (!p && run.geojsonUrl?.includes('storage.googleapis.com')) {
    const u = new URL(run.geojsonUrl);
    p = decodeURIComponent(u.hostname === 'firebasestorage.googleapis.com' ? u.pathname.split('/o/')[1] || '' : u.pathname.split('/').slice(2).join('/'));
  }
  return p ? `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(p)}?alt=media` : run.geojsonUrl;
}

async function score(run, region) {
  const res = await realFetch(mapUrl(run));
  if (!res.ok) throw Error(`map ${res.status}`);
  const geo = await res.json();
  const obs = await loadObservations(run.validFrom, run.validTo);   // same window as the Verify button
  const s = verifyMap(geo, REGIONS[region], obs.points);
  return { id: run.id, cells: s.cells, brier: r5(s.brier), forecast: r5(s.forecast), observed: r5(s.observed),
    bins: s.bins.map(b => [b.count, r5(b.forecast), r5(b.observed)]) };
}

async function main() {
  let prev = {};
  try { prev = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
  const cache = new Map();
  for (const reg of Object.values(prev.regions || {}))
    for (const list of Object.values(reg)) for (const d of list) for (const k of ['trad', 'ai']) if (d[k]?.id) cache.set(d[k].id, d[k]);

  const now = Date.now();
  // Windows run 06:00 UTC to 06:00 UTC; the newest one scored must have ended an hour ago.
  const lastEnd = Math.floor((now - HOUR - 6 * HOUR) / DAY) * DAY + 6 * HOUR;
  const firstStart = lastEnd - DAYS * DAY;
  const runs = (await listRuns(firstStart - 3 * DAY, lastEnd)).filter(r => r.type === 'automated' && r.status === 'completed' && r.geojsonUrl);
  console.log(`${runs.length} Traditional runs listed.`);

  const regions = {};
  let fresh = 0, failed = 0;
  for (const region of Object.keys(REGIONS)) {
    regions[region] = { day0: [], day1: [], day2: [] };
    for (let start = firstStart; start < lastEnd; start += DAY) {
      const date = new Date(start).toISOString().slice(0, 10);
      for (const [tag, bucket] of Object.entries(BUCKET)) {
        const target = start - LEAD[bucket];
        const pick = runs.filter(r => r.region === region && r.id.endsWith(tag) && Math.abs(r.validTo - (start + DAY - 60e3)) < 2 * HOUR)
          .map(r => ({ r, gap: Math.abs(+r.id.split('-')[1] - target) }))
          .filter(x => x.gap <= 3 * HOUR).sort((a, b) => a.gap - b.gap)[0]?.r;
        if (!pick) continue;
        const entry = { date, issued: new Date(+pick.id.split('-')[1]).toISOString().slice(0, 16) + 'Z' };
        for (const [k, run] of [['trad', pick], ['ai', pick.aiRunId ? { id: pick.aiRunId } : null]]) {
          if (!run) continue;
          if (cache.has(run.id)) { entry[k] = cache.get(run.id); continue; }
          try {
            const full = k === 'ai' ? await aiDoc(run.id) : run;
            if (!full?.geojsonUrl || full.status !== 'completed') continue;
            entry[k] = await score(full, region);
            fresh++;
          } catch (e) { failed++; console.warn(`  ${run.id}: ${e.message}`); }
        }
        if (entry.trad) regions[region][bucket].push(entry);
      }
    }
  }
  const out = { generatedAt: new Date().toISOString(), days: DAYS, method: 'run-verification.js · lightning within 20 km · UKWX Europe', regions };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out));
  console.log(`Scored ${fresh} new runs (${failed} failed). Wrote ${OUT}.`);
}

await main();
