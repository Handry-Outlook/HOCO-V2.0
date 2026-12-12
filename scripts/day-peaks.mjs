// Builds v3/data/day-peaks.json: each past day's storm peak per region and product, as shown by the
// calendar's dots. The site reads this one small file instead of querying runs and downloading a map for
// every day of the month. Same rule as the calendar: the last run made that day for that day.
// Incremental: days already in the file are kept. Uses only public data (public runs and their maps).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'v3/data/day-peaks.json');
const BASE = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents';
const FIRST_DAY = '2025-06-01';
const REGION_IDS = ['England', 'Scotland', 'Germany', 'Poland', 'Baltics', 'France'];
const PREFIXES = ['AUTO-', 'AI-AUTO-'];   // ids are <prefix><issue ms>-...
const FIELDS = ['region', 'type', 'status', 'geojsonUrl', 'geojsonPath', 'validFrom', 'startTime', 'createdAt', 'stormHour', 'stormHourPeak', 'cancelled'];

const londonDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = ms => londonDay.format(new Date(ms));
const val = f => f == null ? null : f.stringValue ?? f.booleanValue ?? (f.timestampValue ? Date.parse(f.timestampValue) : null)
  ?? (f.integerValue != null ? +f.integerValue : f.doubleValue ?? null);
const hocoTime = s => { const m = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)/.exec(s || ''); return m ? Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5]) : null; };
const docOf = d => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, val(v)])) });
// Same mapping as the site's regionMatches
const regionOf = rr => { rr = String(rr || 'UK').trim(); if (rr === 'UK' || rr.startsWith('England')) return 'England'; if (rr.startsWith('Scotland')) return 'Scotland'; return rr; };
const riskOf = (p = {}) => { const v = parseFloat(p.risk ?? p.risk_pct ?? p.prob ?? p.probability ?? p.percent ?? p.percentage); return isFinite(v) ? Math.max(0, Math.min(100, v)) : 0; };

async function listRuns(prefix, fromMs, toMs) {
  const ref = s => ({ referenceValue: `projects/hoco-3b23e/databases/(default)/documents/hoco_requests/${s}` });
  const out = []; let after = `${prefix}${fromMs}`;
  for (;;) {
    const body = { structuredQuery: {
      from: [{ collectionId: 'hoco_requests' }],
      select: { fields: FIELDS.map(fieldPath => ({ fieldPath })) },
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'public' }, op: 'EQUAL', value: { booleanValue: true } } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'GREATER_THAN', value: ref(after) } },
        { fieldFilter: { field: { fieldPath: '__name__' }, op: 'LESS_THAN', value: ref(`${prefix}${toMs}`) } }] } },
      orderBy: [{ field: { fieldPath: '__name__' } }], limit: 1000 } };
    const res = await fetch(`${BASE}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw Error(`Run list failed: ${res.status} ${await res.text()}`);
    const rows = (await res.json()).filter(x => x.document).map(x => docOf(x.document));
    out.push(...rows);
    if (rows.length < 1000) break;
    after = rows.at(-1).id;
  }
  return out;
}

// Signed geojsonUrl links expire after 7 days; read by Storage path instead.
function mapUrl(run) {
  let p = run.geojsonPath;
  if (!p && run.geojsonUrl?.includes('storage.googleapis.com')) {
    const u = new URL(run.geojsonUrl);
    p = decodeURIComponent(u.hostname === 'firebasestorage.googleapis.com' ? u.pathname.split('/o/')[1] || '' : u.pathname.split('/').slice(2).join('/'));
  }
  return p ? `https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/${encodeURIComponent(p)}?alt=media` : run.geojsonUrl;
}
async function mapPeak(run) {
  const res = await fetch(mapUrl(run));
  if (!res.ok) throw Error(`map ${res.status}`);
  const g = await res.json();
  let best = 0; for (const f of g.features || []) best = Math.max(best, riskOf(f.properties));
  return Math.round(best * 10) / 10;
}

async function main() {
  let prev = {};
  try { prev = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
  const peaks = {};
  for (const [sk, s] of Object.entries(prev.series || {}))
    s.v.forEach((v, i) => { if (v != null) peaks[`${sk}|${dayKey(Date.parse(s.from + 'T12:00:00Z') + i * 86400e3)}`] = v; });
  const today = dayKey(Date.now());
  const from = Date.parse(FIRST_DAY) - 2 * 86400e3, to = Date.now() + 60e3;

  const runs = [];
  for (const p of PREFIXES) runs.push(...await listRuns(p, from, to));
  console.log(`${runs.length} public runs listed.`);

  // product → { "region|day" → latest run made that day for that day }
  const best = { automated: new Map(), ai: new Map(), timing: new Map() };
  const firstDay = {};   // first day each product has runs: before it, a missing day may just be an older run id
  for (const r of runs) {
    if (r.status !== 'completed' || r.cancelled === true) continue;
    const made = r.createdAt ?? +r.id.split('-').at(r.id.startsWith('AI-') ? 2 : 1);
    const start = r.validFrom ?? hocoTime(r.startTime) ?? made;
    if (!made || !start) continue;
    const k = dayKey(made); if (k !== dayKey(start) || k >= today || k < FIRST_DAY) continue;
    const region = regionOf(r.region); if (!REGION_IDS.includes(region)) continue;
    const prods = [];
    if (r.type === 'automated') { prods.push('automated'); if (r.stormHour === true) prods.push('timing'); }
    else if (r.type === 'ai') prods.push('ai');
    for (const prod of prods) {
      if (prod !== 'timing' && !(r.geojsonPath || r.geojsonUrl)) continue;
      if (!firstDay[prod] || k < firstDay[prod]) firstDay[prod] = k;
      const key = `${region}|${k}`, cur = best[prod].get(key);
      if (!cur || made > cur.made) best[prod].set(key, { ...r, made });
    }
  }

  const jobs = [];
  for (const [prod, m] of Object.entries(best)) for (const [key, r] of m) {
    const ck = key.replace('|', `|${prod}|`);
    if (peaks[ck] != null) continue;
    if (prod === 'timing') { peaks[ck] = Math.round((r.stormHourPeak ?? 0) * 10) / 10; continue; }
    jobs.push([ck, r]);
  }
  console.log(`${jobs.length} maps to read.`);
  let failed = 0, i = 0; const failedKeys = new Set();
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < jobs.length) {
      const [ck, r] = jobs[i++];
      try { peaks[ck] = await mapPeak(r); } catch (e) { failed++; failedKeys.add(ck); console.warn(`  ${r.id}: ${e.message}`); }
    }
  }));

  // Days with no run at all (after a product's first listed run) are stored as -1, as the calendar does.
  for (const prod of ['automated', 'ai', 'timing']) {
    if (!firstDay[prod]) continue;
    // AI HOCO and Hourcast timing are new: every earlier day simply had none (no older run ids to miss).
    const start = prod === 'automated' ? firstDay[prod] : FIRST_DAY;
    for (let t = Date.parse(start + 'T12:00:00Z'); dayKey(t) < today; t += 86400e3)
      for (const region of REGION_IDS) { const ck = `${region}|${prod}|${dayKey(t)}`; if (!failedKeys.has(ck)) peaks[ck] ??= -1; }
  }
  // Compact form: "<region>|<product>" → { from: first day, v: [peak per day from then on, null if unknown] }
  const series = {};
  for (const [ck, v] of Object.entries(peaks)) {
    const [region, prod, k] = ck.split('|'); (series[`${region}|${prod}`] ??= {})[k] = v;
  }
  const out = {};
  for (const [sk, byDay] of Object.entries(series).sort(([a], [b]) => a.localeCompare(b))) {
    const days = Object.keys(byDay).sort(), v = [];
    for (let t = Date.parse(days[0] + 'T12:00:00Z'); dayKey(t) <= days.at(-1); t += 86400e3) v.push(byDay[dayKey(t)] ?? null);
    out[sk] = { from: days[0], v };
  }
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), through: today, series: out }));
  console.log(`${Object.keys(peaks).length} day peaks written (${failed} maps failed).`);
}
main().catch(e => { console.error(e); process.exit(1); });
