// HOCO Nowcast: does all the work off the page's main thread, so the map stays smooth. Nothing is sent to a server.
import * as N from './nowcast-core.js';
import { severe, soundings, soundingStatus } from './nowcast-severe.js';
import { flashes, stability } from './nowcast-sat.js';
const DATA = 'https://handry-outlook.github.io/HOCO-V2.0/v3-next/data/nowcast/';
const FS = 'https://firestore.googleapis.com/v1/projects/hoco-3b23e/databases/(default)/documents', ST = 'https://firebasestorage.googleapis.com/v0/b/hoco-3b23e.firebasestorage.app/o/', UKWX = 'https://ukwx.duckdns.org/lightning';
const pad = (n) => String(n).padStart(2, '0'), iso = (s) => new Date(s * 1000).toISOString(), val = (f) => f == null ? null : f.stringValue ?? f.timestampValue ?? f.booleanValue ?? f.integerValue ?? f.doubleValue ?? null;
const keep = (m, k, v, max) => { m.set(k, v); while (m.size > max) m.delete(m.keys().next().value); return v; };
const grids = {}, grid = (r, f = 1) => grids[r + f] ??= N.makeGrid(r, f), wide = {}, gridW = (r, f = 1) => wide[r + f] ??= N.makeGrid(r, f, undefined, N.MARGIN), strikes = new Map(), frames = new Map(), hours = new Map(), lists = new Map(); let W = null, demos = null, jobs = {};
const say = (id, m, slot) => postMessage({ id, slot, step: m });
const again = async (u, o) => { for (let i = 0; ; i++) try { return await fetch(u, o); } catch (e) { if (i > 1) throw e; await new Promise(r => setTimeout(r, 700 * (i + 1))); } };

// UK and Ireland days up to 21 Dec 2026 are kept here as small files; anything else comes from the full European file
let small = null; async function dayUK(d) { small ??= fetch(DATA + 'strikes/index.json').then(r => r.json()).then(j => j.days).catch(() => ({})); const n = (await small)[d]; if (n == null) return null; if (!n) return []; const r = await again(`${DATA}strikes/${d}.bin`); if (!r.ok) return null; const b = new DataView(await r.arrayBuffer()), t0 = Date.parse(d + 'T06:00Z') / 1000, u = (i) => b.getUint16(i * 2, true); return Array.from({ length: n }, (_, i) => ({ t: t0 + 2 * u(i), lon: u(n + i) / 65535 * 18 - 11.5, lat: u(2 * n + i) / 65535 * 13 + 48 })); }
let uk = true; async function dayStrikes(d, live) {
  if (!live && uk) { const k = 'uk' + d; if (!strikes.has(k)) { const p = await dayUK(d).catch(() => null); if (p) keep(strikes, k, { p, src: 'UK archive' }, 6); } if (strikes.has(k)) return strikes.get(k); }   // archive files run 06:00 to 06:00 UTC; only the UK part is kept
  const c = strikes.get(d); if (c && (!live || Date.now() - c.at < 45000)) return c;
  const r = await again(live ? UKWX + '/europe' : `${UKWX}/archive/europe/${d}.json`, live ? { cache: 'no-cache' } : {}); if (!r.ok) throw Error('No lightning data for this time.');
  const j = await r.json(), p = []; for (const q of j.points || []) if (q.lon > -12 && q.lon < 29.5 && q.lat > 40.5 && q.lat < 61.5) p.push(q); return keep(strikes, d, { p, at: Date.now(), to: Date.parse(j.fetched_at) / 1000, src: live ? 'UKWX Europe (live)' : 'UKWX Europe (archive)' }, 3); }
async function frame(region, fine, ms, live) { const k = region + fine + ms; if (frames.has(k)) return frames.get(k); const G = gridW(region, fine); let z = await N.radarFrame(G, ms, live); if (!z && live) z = await N.radarFrame(G, ms, false); return z ? keep(frames, k, z, 40) : null; }

// ---- Hourcast: stored maps for the demo storms, else the automatic runs issued by then, else the daily map with a typical daily cycle
const normRegion = (r) => { const rr = String(r || 'UK').trim(); return (rr === 'UK' || rr.startsWith('England')) ? 'England' : rr.startsWith('Scotland') ? 'Scotland' : rr; };
const query = async (from, to) => {
  const k = from + '|' + to; if (lists.has(k)) return lists.get(k);
  const r = await again(FS + ':runQuery', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: 'hoco_requests' }],
    select: { fields: ['region', 'status', 'stormHour', 'geojsonPath', 'geojsonUrl', 'type', 'createdAt', 'cancelled'].map(fieldPath => ({ fieldPath })) },
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: new Date(from).toISOString() } } },
      { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'LESS_THAN_OR_EQUAL', value: { timestampValue: new Date(to).toISOString() } } },
    ] } },
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: 400,
  } }) });
  if (!r.ok) return [];
  const o = (await r.json()).filter?.(x => x.document).map(x => {
    const f = x.document.fields || {}, id = x.document.name.split('/').pop();
    const type = val(f.type);
    if (val(f.cancelled) === true) return null;
    if (type ? type !== 'automated' : !id.startsWith('AUTO-')) return null;
    const region = normRegion(val(f.region));
    const crMs = Date.parse(val(f.createdAt) || ''), autoMs = +id.split('-')[1];
    const issued = Number.isFinite(crMs) ? crMs / 1000 : Number.isFinite(autoMs) ? autoMs / 1000 : 0;
    return {
      id, i: issued + 900, region,
      hour: val(f.stormHour) === true, st: val(f.status),
      url: val(f.geojsonUrl) || null,
      path: val(f.geojsonPath) || `forecasts/${id}.geojson`,
      day: /-Day(\d)/.exec(id)?.[1] || '0',
    };
  }).filter(Boolean) || [];
  return keep(lists, k, o, 12);
};
async function pts(url) { if (hours.has(url)) return hours.get(url); const r = await again(url); if (!r.ok) return null; return keep(hours, url, N.pointsOf(await r.json()), 60); }
const DIURNAL = (() => { const c = Array.from({ length: 24 }, (_, h) => 0.35 + Math.exp(-(((h + 0.5 - 15.5) / 3.2) ** 2))), s = c.reduce((a, b) => a + b, 0) * 4; return c.map(x => x / s); })();
// nothing saved for that time: a low, even chance that follows the time of day, so radar, lightning and satellite do the work
const flat = (G, T) => { const t0 = Math.floor(T / 3600) * 3600 - 7200, g = new Float32Array(G.n).fill(1); return { hc: Array.from({ length: 7 }, (_, i) => { const f = 0.02 * 24 * 4 * DIURNAL[new Date((t0 + i * 3600) * 1000).getUTCHours()]; return { a: t0 + i * 3600, b: t0 + (i + 1) * 3600, i: 0, g: g.map(() => f) }; }), src: 'None', note: 'no HOCO forecast was saved for this time and region, so it runs on radar, lightning and satellite alone' }; };
// is a place inside Hourcast's severe outline for the hour? null when there is no outline to look at
const outlines = new Map(); async function outline(hc, T) { const m = hc.find(w => T >= w.a && T < w.b); if (!m || !('sv' in m)) return () => null; if (!m.sv) return () => false; if (!outlines.has(m.sv)) try { keep(outlines, m.sv, await (await again(m.sv)).json(), 12); } catch (e) { return () => null; } const P = (outlines.get(m.sv).features || []).filter(f => f.properties?.feature_type === 'severity_polygon' && f.geometry && +f.properties.level >= 1).flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  const inR = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; }; return (la, lo) => P.some(p => inR(p[0], lo, la) && !p.slice(1).some(h => inR(h, lo, la))); }
// the hours of one Hourcast run, from its public list
const runs = new Map(); async function runHours(id) { if (!runs.has(id)) { const d = await (await again(`${FS}/system_stats/storm_timing_run_${encodeURIComponent(id)}`)).json(), f = d.fields; keep(runs, id, f && { id, region: val(f.region), issued: Date.parse(val(f.issuedAt)) / 1000 || null, windows: (f.windows?.arrayValue?.values || []).map(x => x.mapValue.fields).map(x => ({ a: Date.parse(val(x.validFrom)) / 1000, b: Date.parse(val(x.validTo)) / 1000, u: val(x.geojsonUrl), sv: val(x.severity?.mapValue?.fields?.geojsonUrl) })).filter(x => x.b > x.a && x.u).sort((x, y) => x.a - y.a) }, 8); } return runs.get(id); }
// the Hourcast that was open on the map (or chosen by the user) when Nowcast was opened, if it covers this time
async function opened(base, region, G, T) { if (!base || !base.windows?.length || normRegion(base.region) !== region || !base.windows.some(x => T + 1800 >= x.a && T + 1800 < x.b)) return null; const hc = (await Promise.all(base.windows.filter(x => x.b > T - 7200 && x.a < T + 10800).map(async x => { const p = await pts(x.u).catch(() => null), hrs = (x.b - x.a) / 3600, k = hrs > 1 ? hrs ** -0.8 : 1; if (!p) return null; const g = N.hourGrid(G, p); return { a: x.a, b: x.b, i: 0, sv: x.sv, g: k < 1 ? g.map(v => v * k) : g }; }))).filter(Boolean);
  const when = base.issued ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(base.issued * 1000) : null;
  const kind = base.manual ? 'Manual Hourcast' : 'Hourcast';
  return hc.some(x => T + 1800 >= x.a && T + 1800 < x.b) ? { hc, src: kind, note: `${base.label || (base.manual ? 'your linked manual Hourcast run' : 'the run you had open')}${when ? `, issued ${when}` : ''}`, id: base.id || null, issued: base.issued || null, manual: !!base.manual } : null; }
// Resample a legacy England demo .bin frame (nc x nr on LEGACY_ENGLAND) onto the unified HOCO England grid G, blending smoothly onto a scalar or full-box background grid.
function resampleLegacy(src, d, G, fillOrGrid) {
  const L = N.LEGACY_ENGLAND, my = (l) => Math.log(Math.tan(Math.PI / 4 + l * Math.PI / 360));
  const yN = my(L.N), yS = my(L.S), dx = (L.E - L.W) / d.nc, dy = (yN - yS) / d.nr, out = new Float32Array(G.n);
  const bgAt = typeof fillOrGrid === 'number' ? () => fillOrGrid : (k) => fillOrGrid[k];
  for (let r = 0; r < G.NR; r++) {
    const la = G.lat(r), y = my(la), fr = (yN - y) / dy - 0.5;
    for (let c = 0; c < G.NC; c++) {
      const lo = G.lon(c), fc = (lo - L.W) / dx - 0.5, k = r * G.NC + c, bg = bgAt(k);
      if (fr < 0 || fc < 0 || fr >= d.nr - 1 || fc >= d.nc - 1) { out[k] = bg; continue; }
      const r0 = fr | 0, c0 = fc | 0, a = fr - r0, b = fc - c0, q = r0 * d.nc + c0;
      const interp = (src[q] * (1 - b) + src[q + 1] * b) * (1 - a) + (src[q + d.nc] * (1 - b) + src[q + d.nc + 1] * b) * a;
      const edge = Math.min(fr, fc, d.nr - 1 - fr, d.nc - 1 - fc);
      const u = Math.max(0, Math.min(1, edge / 10));
      const taper = 0.5 - 0.5 * Math.cos(Math.PI * u);
      out[k] = bg + taper * (interp - bg);
    }
  }
  return out;
}
// Latest full-box Day 0 HOCO forecast mapped onto hourly probabilities via the diurnal curve (fitted factor 2.3).
async function dayFallbackGrid(R, G, dayFallback = null) {
  const makeGridObj = (id, issued, day) => ({
    id,
    issued,
    gridAt: (a) => {
      const exp = 2.3 * 4 * DIURNAL[new Date(a * 1000).getUTCHours()];
      return day.map(x => 1 - (1 - Math.min(0.98, x)) ** exp);
    },
  });
  if (dayFallback?.geo) {
    const day = N.geoToGrid(G, dayFallback.geo);
    if (day.some(v => v > 0)) return makeGridObj(dayFallback.id || 'day0', dayFallback.issued || null, day);
  }
  const D = R.filter(r => r.day === '0' && !r.hour).sort((a, b) => b.i - a.i)[0] || R.filter(r => r.day === '0').sort((a, b) => b.i - a.i)[0];
  if (!D) return null;
  let geo = null;
  // Prefer Firebase Storage alt=media URL because GCS signed URLs expire after 7 days.
  for (const u of [ST + encodeURIComponent(D.path) + '?alt=media', D.url]) {
    if (!u) continue;
    try { const res = await again(u); if (res.ok) { geo = await res.json(); break; } } catch { geo = null; }
  }
  if (!geo) return null;
  const day = N.geoToGrid(G, geo);
  if (!day.some(v => v > 0)) return null;
  return makeGridObj(D.id, D.i - 900, day);
}
async function hourcast(region, G, T, base, dayFallback = null) {
  const own = region; region = N.REGIONS[region].src || region; const mine = await opened(base, region, G, T).catch(() => null); if (mine) return mine;
  // Check Firestore automatic Hourcast runs FIRST (full unified region bounding box), before legacy demo .bin fallbacks.
  let R = [];
  try { R = (await query(Math.round((T - 30 * 3600) * 1000), Math.round(T * 1000))).filter(r => r.region === region && r.i <= T && (!r.st || r.st === 'completed')); } catch (e) { R = []; }
  const H = R.filter(r => r.hour && r.day !== '2').sort((a, b) => b.i - a.i || a.day - b.day), hc = [], need = [T - 7200, T + 3 * 3600], cover = new Set(); let first = null;
  for (const r of H) { if (need[0] >= r.i && first && cover.size >= 5) break; try { const doc = await (await again(`${FS}/system_stats/storm_timing_run_${r.id}`)).json(), w = (doc.fields?.windows?.arrayValue?.values || []).map(x => x.mapValue.fields).map(f => ({ a: Date.parse(val(f.validFrom)) / 1000, b: Date.parse(val(f.validTo)) / 1000, u: val(f.geojsonUrl), sv: val(f.severity?.mapValue?.fields?.geojsonUrl) })).filter(x => x.b > need[0] && x.a < need[1] && x.b - x.a <= 7200);
    for (const x of w) { const h = Math.floor(x.a / 3600); if (cover.has(h)) continue; const p = await pts(x.u); if (!p) continue; cover.add(h); first ??= r; hc.push({ a: x.a, b: x.b, i: 0, sv: x.sv, g: N.hourGrid(G, p) }); } if (cover.size >= 6) break; } catch (e) { /* try next run */ } }
  if (hc.some(w => T + 1800 >= w.a && T + 1800 < w.b)) return { hc, src: 'Hourcast', note: `issued ${iso(first.i - 900).slice(11, 16)} UTC`, id: first?.id || null, issued: first ? first.i - 900 : null, manual: false };
  // Legacy demo archive fallback (England core .bin) only when Firestore has no Hourcast windows covering T; blend with full-box Day 0 outside LEGACY_ENGLAND.
  const dayBg = await dayFallbackGrid(R, G, dayFallback);
  demos ??= await fetch(DATA + 'index.json').then(r => r.ok ? r.json() : []).catch(() => []);
  const d = own === region && demos.find(x => x.region === region && T >= x.a + 7200 && T <= x.b - 1800);
  if (d) {
    const k = 'demo2-' + d.id + '-' + G.NC + 'x' + G.NR + '-' + (dayBg?.id || 'flr');
    if (!hours.has(k)) {
      const b = new Uint8Array(await new Response((await fetch(`${DATA}${d.id}.bin`)).body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), nw = b.length / (d.nc * d.nr), dHc = [];
      for (let i = 0; i < nw; i++) {
        const p = new Float32Array(d.nc * d.nr); for (let q = 0; q < p.length; q++) p[q] = b[i * p.length + q] / 250;
        const a = d.a + i * 3600;
        const bg = dayBg ? dayBg.gridAt(a) : 0.02 * 24 * 4 * DIURNAL[new Date(a * 1000).getUTCHours()];
        dHc.push({ a, b: a + 3600, i: 0, g: resampleLegacy(p, d, G, bg) });
      }
      keep(hours, k, dHc, 60);
    }
    return {
      hc: hours.get(k), src: 'Hourcast',
      note: dayBg ? 'saved archive demo for England & Wales; daily outlook used for Ireland, Scotland and the North Sea' : 'saved archive demo for England & Wales; diurnal floor outside legacy box',
      dayMapNote: dayBg ? 'Ireland, Scotland & North Sea use the daily outlook' : null,
      id: `demo-${d.id}`, issued: d.a, manual: false,
    };
  }
  if (!dayBg) return flat(G, T);
  const t0 = Math.floor(T / 3600) * 3600 - 7200;
  return {
    hc: Array.from({ length: 7 }, (_, i) => { const a = t0 + i * 3600; return { a, b: a + 3600, i: 0, g: dayBg.gridAt(a) }; }),
    src: 'Daily map',
    note: 'no Hourcast was saved for this time, so the daily outlook with a typical daily cycle is used for the whole region',
    dayMapNote: 'Whole region uses the daily outlook',
    id: dayBg.id || null, issued: dayBg.issued || null, manual: false,
  };
}

const LE = N.SLOTS, set = (T, region) => { const g = region === 'England' && W.held.find(h => T >= h.a && T < h.b); return g ? g.set : 'all'; };
const pick = (T, region) => { const k = set(T, region), q = W.radar; return [N.fillWeights(q.sets[k]), q.hour[k]]; };
onmessage = async ({ data: q }) => { const slot = q.slot || 'a', id = jobs[slot] = (jobs[slot] || 0) + 1, dead = () => id !== jobs[slot], tm = {}; try {
  if (!W) { const [a, c] = await Promise.all([fetch(DATA + 'weights.json?v=20').then(r => r.json()), fetch(DATA + 'clutter.json?v=19').then(r => r.json())]); W = a; W.echoes = Object.keys(c).filter(g => Array.isArray(c[g])).flatMap(g => { const from = N.makeGrid(g === 'England' ? N.LEGACY_ENGLAND : g, 1); return c[g].map(k => [from.lat((k / from.NC) | 0), from.lon(k % from.NC)]); }); } const { region, fine } = q, GW = gridW(region), G = grid(region); if (!GW.clutter) { const m = new Uint8Array(GW.n); for (const [la, lo] of W.echoes) { const k = GW.cell(la, lo); if (k >= 0) m[k] = 1; } GW.clutter = gridW(region, 2).clutter = m; } uk = ['England', 'Scotland', 'Ireland'].includes(region); const live = q.t == null; say(q.id, 'Loading lightning…', slot);
  let T, P = [], strikeSrcs = new Set(); if (live) { const c = await dayStrikes('live', true); T = Math.floor(c.to / 300) * 300; P = c.p; if (c.src) strikeSrcs.add(c.src); const st = Math.floor((T - 21600) / 86400) * 86400 + 21600; if (T - st < 9000) { const c2 = await dayStrikes(iso(st - 86400).slice(0, 10)); P = P.concat(c2.p); if (c2.src) strikeSrcs.add(c2.src); } }
  else { T = Math.round(q.t / 300) * 300; const now = Date.now() / 1000; if (T > now) throw Error('That time is in the future. Pick an earlier one, or use Live.'); const st = (t) => Math.floor((t - 21600) / 86400) * 86400; for (const s of new Set([st(T - 9000), st(T), Math.min(st(T + 10800), st(now))])) { const cs = now < s + 108000 + 600 ? await dayStrikes('live', true) : await dayStrikes(iso(s).slice(0, 10)); P = P.concat(cs.p); if (cs.src) strikeSrcs.add(cs.src); } }
  if (dead()) return; let base = live ? null : q.base || null; if (!live && !base && q.run) { base = await runHours(q.run).catch(() => null); if (dead()) return; if (base) postMessage({ id: q.id, slot, base: { id: base.id, region: base.region, windows: base.windows.map(x => ({ a: x.a, b: x.b })) } }); } say(q.id, 'Loading radar…', slot); const t0 = Math.floor(T / 86400) * 86400 - 86400, NB = 3 * 288, B = N.binStrikes(GW, q.drop ? P.filter(p => p.t < T - q.drop * 60 || p.t > T) : P, t0, NB); let lag = 0;
  if (live) { for (lag = 5; lag <= 30; lag += 5) if (await frame(region, 1, (T - lag * 60) * 1000, true)) break; if (lag > 30) lag = 10; }
  const D = { G: GW, t0, NB, bins: B.bins, radar: new Map(), lag, hc: [] }, rf = [0, 15, 30, 45, 60, 75].map(m => (T - (lag + m) * 60) * 1000);   // the older frames steady the movement and let it check its last forecast
  const e0 = lag, early = Promise.all([...[e0, e0 + 10, e0 + 30, e0 + 5, e0 + 15].map(m => frame(region, 1, (T - m * 60) * 1000, live)), stability(GW, T).catch(() => null)]);
  const [h] = await Promise.all([hourcast(region, GW, T, base, q.dayFallback || null), ...rf.map(async ms => { const z = await frame(region, 1, ms, live); if (z) D.radar.set(ms, z); })]); if (dead()) return; if (!h.hc) throw Error('No HOCO forecast was saved for this time and region.'); D.hc = h.hc;
  const b0Init = (T - t0) / 300; let S = N.state(D, b0Init);
  // a lightning feed that has stopped would look like every storm dying at once
  let europe = null; if (live) { let last = 0, before = 0; for (const p of P) if (p.t <= T && p.t > last) last = p.t; for (const p of P) if (p.t <= last && p.t > last - 3600) before++; europe = { gap: T - last, before }; }
  const gap = N.feedGap(D, b0Init, europe); if (gap && !q.nohold) { D.bins = N.holdStrikes(D, b0Init, gap, S.mot); D.slot = null; S = N.state(D, b0Init); }
  D.align = N.alignHourcast(D, S);
  const alignInfo = D.align.km >= 12 && D.align.conf >= 0.15 ? { km: Math.round(D.align.km), dir: D.align.dir, conf: Math.round(D.align.conf * 100) } : null;
  const hot = N.initiationHotspots(D, S);
  let env = null, init = null;
  if (hot.points.length) {
    say(q.id, 'Checking sounding…', slot);
    const airs = await soundings(hot.points.map(p => [p.lat, p.lon]), T, { maxPts: hot.points.length, timeoutMs: 4000 });
    if (dead()) return;
    const samples = hot.points.map((p, idx) => ({ ...p, air: airs[idx] })).filter(s => s.air);
    env = samples.length ? N.soundingField(GW, samples, hot.sigmaKm) : null;
    if (samples.length) {
      const quiet = samples.filter(s => s.kind === 'quiet'), stormSamples = samples.filter(s => s.kind === 'storm'), use = quiet.length ? quiet : samples;
      const avg = (fn) => use.reduce((a, s) => a + fn(s.air), 0) / use.length;
      const initNowMax = Math.max(...use.map(s => s.air.initNow ?? s.air.initScore ?? 0));
      const initPeakMax = Math.max(...use.map(s => s.air.initPeak ?? s.air.initScore ?? 0));
      const maintMax = Math.round(Math.max(...samples.map(s => s.air.maintPeak ?? 0)) * 100);
      const shearMax = Math.round(Math.max(...samples.map(s => s.air.shearMax3h ?? s.air.shear ?? 0)));
      const capeMax = Math.round(Math.max(...use.map(s => s.air.capeMax3h ?? s.air.cape ?? 0)));
      const cinVals = use.map(s => s.air.cinNow).filter(Number.isFinite);
      const cinMinVals = use.map(s => s.air.cinMin3h).filter(Number.isFinite);
      const cinNow = cinVals.length ? Math.round(cinVals.reduce((a, b) => a + b, 0) / cinVals.length) : null;
      const cinMin3h = cinMinVals.length ? Math.round(cinMinVals.reduce((a, b) => a + b, 0) / cinMinVals.length) : null;
      const liVals = use.map(s => s.air.liMin3h).filter(Number.isFinite);
      const liMin = liVals.length ? +Math.min(...liVals).toFixed(1) : null;
      const lapse = +avg(a => a.lapseMax || 0).toFixed(1);
      const gammaM = +avg(a => a.gammaM || 5.5).toFixed(1);
      const lclMin = Math.round(Math.min(...use.map(s => s.air.lclMin3h ?? 1000)));
      const spread = +avg(a => a.spreadMin3h ?? 0).toFixed(1);
      const rising = initPeakMax - initNowMax > 0.12;
      const pctNow = Math.round(initNowMax * 100), pctPeak = Math.round(initPeakMax * 100);
      const stormLongNote = stormSamples.length > 0 && maintMax >= 55
        ? `Active storm inflow supports longevity (${maintMax}%, shear up to ${shearMax} m/s).`
        : '';
      const baseNote = !quiet.length
        ? (stormLongNote || `Non-electrified radar core${samples.length > 1 ? 's' : ''} relaxed initially via buoyancy (CAPE up to ${capeMax} J/kg).`)
        : rising
          ? `Little radar sign yet, but sounding potential rises ${pctNow}%→${pctPeak}% over 3 h${cinNow != null && cinMin3h != null && cinMin3h < cinNow ? ` (CIN ${cinNow}→${cinMin3h} J/kg)` : ''} — keeping Hourcast's focused initiation area.`
          : initPeakMax >= 0.50
            ? `Little radar sign yet, but sounding supports initiation (${pctNow}%→${pctPeak}%, CAPE up to ${capeMax} J/kg) — preserving Hourcast's focused area.`
            : `Sounding initiation potential ${pctNow}%→${pctPeak}% (CAPE up to ${capeMax} J/kg${cinNow != null ? `, CIN ${cinNow} J/kg` : ''}) — damping quiet areas smoothly from Hourcast.`;
      const note = quiet.length && stormLongNote ? `${baseNote} ${stormLongNote}` : baseNote;
      init = {
        checked: hot.quietCount, coresChecked: hot.coreCount, stormChecked: hot.stormCount || 0, got: samples.length, quietGot: quiet.length, stormGot: stormSamples.length,
        initNow: pctNow, initPeak: pctPeak, score: pctPeak, maintMax, shearMax,
        capeMax, cinNow, cinMin3h, liMin, lapse, gammaM, lclMin, spread,
        sigmaKm: Math.round(hot.sigmaKm), pThresh: Math.round(hot.pThresh * 100), note,
      };
    } else {
      const stSnd = soundingStatus();
      init = {
        unavailable: true, status: stSnd.status,
        checked: hot.quietCount, coresChecked: hot.coreCount, stormChecked: hot.stormCount || 0, got: 0,
        note: stSnd.status === 'daily_limit' ? 'Soundings unavailable (daily limit reached) — using neutral atmosphere.' : 'Soundings unavailable — using neutral atmosphere.',
      };
    }
  }
  say(q.id, 'Working it out…', slot); const b0 = (T - t0) / 300; let c = performance.now(); const [w, hw] = pick(T, region), G2 = grid(region, 2), out = [], F = [];
  // the forecast itself, on 5 km cells. Where we are less sure it is also smoothed more.
  for (const L of LE) { const f = N.fields(D, S, L); F.push(f); if (!f) { out.push(null); continue; } out.push(N.predict(D, S, L, w, f, env)); }
  // the hour view, on the same measure as Hourcast: within 20 km, in the hour from each start time
  const check = N.selfCheck(D, b0, w), at = (s) => { const i = s / 30, a = hw[Math.floor(i)], b = hw[Math.ceil(i)], f = i % 1; return a.map((x, j) => x * (1 - f) + b[j] * f); };
  const [e1, e2, e3, e5, e15, li] = await early; if (dead()) return; const EA = N.earlySigns(D, S, e1, e2, e3, li);
  const RR = N.hourRadar(D, S), hourly = N.STARTS.map((s, i) => { const u = N.unionOf(GW, out, i), h = N.hcAligned(D, T + s * 60 + 1800, T); if (!u || !h) return null; const pNow = N.hourMap(GW, N.hourInputs(GW, u, h, RR, S, s), check, at(s)); return Uint8Array.from(N.upsample(GW.crop(N.earlyBoost(D, S, EA, pNow, s)), G, G2), x => Math.round(250 * x)); });
  if (q.tab) { const n = GW.n, known = Math.min(Date.now() / 1000, T + 10800), runP = (o) => { Object.assign(N.OPT, o); const O = LE.map(L => N.predict(D, S, L, w, N.fields(D, S, L), env)); Object.assign(N.OPT, { lat: true, tr: true }); return O; }; const o1 = runP({ lat: false }), o2 = runP({ lat: false, tr: false });
    const clip = (x, a, b) => x < a ? a : x > b ? b : x, f0 = e1 ? Float32Array.from(e1) : new Float32Array(n), one = (t) => { const o = new Float32Array(n); for (let k = 0; k < n; k++) if (f0[k] >= t && !S.still?.[k] && !GW.clutter[k]) o[k] = 1; return o; };
    const z20 = GW.dilate(one(22)), z30 = GW.dilate(one(30)), z40 = GW.dilate(one(40)), w20 = GW.blur(one(18), 40), far = S.far, step = q.tab, cols = 28, rows = [], ok = (k) => !S.still?.[k] && !GW.clutter[k], pr = (z, m) => z && N.carry(GW, GW.dilate(Float32Array.from(z)), S.mot, m), p5 = pr(e5, 5), p10 = pr(e2, 10), p15 = pr(e15, 15), p30 = pr(e3, 30), bg = GW.blur(f0, 18);
    const mk = (fn) => { const o = new Float32Array(n); for (let k = 0; k < n; k++) if (f0[k] >= 22 && ok(k)) o[k] = clip(fn(k, f0[k]), 0, 1); return o; }, sm = (F) => GW.blur(GW.dilate(F), 8);
    const cell = mk((k, v) => v >= 28 ? (v - bg[k] - 10) / 18 : 0), g5 = mk((k, v) => p5 ? (v - Math.max(12, p5[k])) / 12 : 0), g10 = mk((k, v) => p10 ? (v - Math.max(12, p10[k])) / 15 : 0), g15 = mk((k, v) => p15 ? (v - Math.max(12, p15[k])) / 18 : 0), born = mk((k, v) => p30 && p30[k] < 22 && v >= 26 ? (v - 22) / 14 : 0), gm = Float32Array.from(g5, (x, k) => Math.max(x, g10[k], g15[k], born[k])), gw = GW.blur(gm, 30), cw = GW.blur(cell, 30);
    const lvl = GW.blur(GW.dilate(mk((k, v) => (v - 22) / 33)), 6);
    const hr = [0, 30, 60, 120].map(s => { const i = s / 15, h = N.hcAligned(D, T + s * 60 + 1800, T), raw = N.hcStep(D, T + s * 60 + 1799, T)?.g, hour = (O) => { const u = N.unionOf(GW, O, i); return u && h ? N.hourMap(GW, N.hourInputs(GW, u, h, RR, S, s), check, at(s)) : null; }, mv = (F) => N.carry(GW, F, S.mot, s + 35); return h && { s, h, raw, hw: GW.blur(h, 40), a: hour(out), b: hour(o1), c: hour(o2), F: [EA.sig, sm(cell), sm(g5), sm(g10), sm(g15), sm(born), gw, cw, GW.blur(z20, 8), GW.blur(z30, 8), GW.blur(z40, 8), w20, lvl].map(mv), lv: mv(EA.live), far: mv(far), y: T + s * 60 + 3600 <= known ? N.footprint(GW, D.bins, b0 + s / 5, b0 + s / 5 + 12) : null }; });
    const mm = GW.blur(N.footprint(GW, D.bins, b0 - 24, b0), 60);
    for (let r = (q.off || 0) % step; r < GW.NR; r += step) for (let c = (q.off || 0) % step; c < GW.NC; c += step) { const k = r * GW.NC + c; if (!GW.isIn(k)) continue; const la = GW.lat(r), lo = GW.lon(c); for (const H of hr) { if (!H || !H.y) continue; rows.push(H.s, la, lo, H.y[k], H.a[k], H.b[k], H.c[k], H.h[k], H.raw ? H.raw[k] : H.h[k], H.hw[k], ...H.F.map(F => F[k]), EA.near[k], H.lv[k], H.far[k], S.trustField[k], li && Number.isFinite(li[k]) ? li[k] : 99, mm[k]); } }
    const R = Float32Array.from(rows); postMessage({ id: q.id, T, cols, tab: R, src: h.src, note: h.note, trust: S.trust, speed: S.speed, check, init: init?.status || !!init }, [R.buffer]); return; }
  tm.base = Math.round(performance.now() - c); c = performance.now(); for (let i = 0; i < out.length; i++) out[i] = GW.crop(out[i]); const sure = F.map((f, i) => f && GW.crop(N.certainty(f, GW, LE[i]))), soft = out.map((p, i) => { if (!p) return null; const w = G.blur(p, 5 + LE[i] / 18), o = new Float32Array(G.n); for (let k = 0; k < G.n; k++) { const m = 0.35 + 0.65 * Math.min(1, sure[i][k] * 1.4); o[k] = m * p[k] + (1 - m) * w[k]; } return o; }),
    mix = (i, sharp) => { if (!out[i]) return null; const b = N.upsample(soft[i], G, G2), s = sharp && N.upsample(sure[i], G, G2), o = new Uint8Array(G2.n); for (let k = 0; k < G2.n; k++) { const a = sharp ? Math.min(1, s[k] * 1.4) : 0; o[k] = Math.round(250 * (sharp ? a * sharp[k] + (1 - a) * b[k] : b[k])); } return o; };
  const maps = LE.map((_, i) => mix(i)); tm.draw = Math.round(performance.now() - c); const show = (g) => g ? Uint8Array.from(N.upsample(g, G, G2), x => Math.round(250 * x)) : null, hc = LE.map(L => show(GW.crop(N.hcStep(D, T + L * 60 - 450, T)?.g))), hcHour = N.STARTS.map(s => show(GW.crop(N.hcStep(D, T + s * 60 + 1799, T)?.g)));
  const cal15 = N.calibrateSlots15(G, out, hourly);
  const slots15 = cal15 ? cal15.map(p => Uint8Array.from(N.upsample(Float32Array.from(p, x => x / 250), G, G2), x => Math.round(250 * x))) : null;
  const known = live ? T : Math.min(Date.now() / 1000, T + 10800), near = (P.length ? P : []).filter(p => p.t >= T - 900 && p.t < (live ? T : T + 10800) && G.cell(p.lat, p.lon) >= 0).map(p => [p.lon, p.lat, p.t]), allBins = live ? null : N.binStrikes(G2, P, t0, NB).bins, hitHour = live ? null : N.STARTS.map(s => T + s * 60 + 3600 <= known ? Uint8Array.from(G2.dilate(N.footprint(G2, allBins, b0 + s / 5, b0 + s / 5 + 12))) : null), hit = live ? null : LE.map(L => T + L * 60 <= known ? Uint8Array.from(N.footprint(G2, allBins, b0 + L / 5 - 3, b0 + L / 5)) : null);
  const radarFrames = [...D.radar.keys()].sort((a, b) => b - a);
  const stTimes = N.satTimes(T);
  const meta = {
    radarFrames, radarExpected: rf.length, lag,
    strikesWindow: [T - 900, T], strikesCount15m: near.filter(s => s[2] < T).length,
    strikesTrustWindow: [T - 7200, T], strikesSource: [...strikeSrcs].join(' + ') || 'UKWX',
    hourcast: { src: h.src, note: h.note, dayMapNote: h.dayMapNote || null, id: h.id || null, issued: h.issued || null, manual: !!h.manual, windows: h.hc.length },
    sat: { liTimes: null, irTimes: stTimes.ir || [] },
    align: alignInfo,
    initiation: init,
    early: EA ? (() => { let c = 0, u = 0; for (let k = 0; k < GW.n; k++) if (GW.isIn(k) && EA.sig[k] > .5 && EA.near[k] < .3) { c++; if (li && li[k] < -3) u++; } return { cells: c, unstable: u, li: !!li }; })() : null,
    feedGap: gap * 5, late: live && Date.now() / 1000 - T > 1200 ? Math.round((Date.now() / 1000 - T) / 60) : 0,
    soundings: { air: null, asked: null },
  };
  const dir = (Math.atan2(S.mot.g[0], -S.mot.g[1]) * 180 / Math.PI + 360) % 360, msg = { id: q.id, slot, T, region, live, lag, leads: LE, maps, hc, starts: N.STARTS, hourly, slots15, hcHour, hitHour, check, strikes: near, hit, radar: GW.crop(S.z0), radarT: S.z0 ? T - lag * 60 : null, src: h.src, note: h.note, align: alignInfo, init, meta, held: set(T, region) !== 'all', trust: S.trust, speed: S.speed * 60, dir, tm, dim: [G2.NC, G2.NR, G.NC, G.NR], box: [G.W, G.north, G.east, G.south] };
  postMessage(q.lean ? { id: q.id, T, hourly, hitHour, box: msg.box, dim: msg.dim, tm, gap: msg.meta.feedGap, src: h.src } : msg); return;
  // flashes the satellite saw: shown on the map only. At its 10 to 15 minute delay it did not make the forecast itself any better.
  flashes(G, T, live).then(f => { if (!dead()) postMessage({ id: q.id, slot, flash: f && f.map(k => [G.lon(k % G.NC), G.lat((k / G.NC) | 0)]), flashTimes: f?.times || [] }); });
  if (q.severe && S.z0) { const c = performance.now(); outline(h.hc, T + 900).then(o => severe(D, S, o)).then(r => { if (!dead()) postMessage({ id: q.id, slot, severe: r.flags.filter(f => G.cell(f.la, f.lo) >= 0), seen: r.cells, asked: r.asked, air: r.air, ms: Math.round(performance.now() - c) }); }).catch(e => postMessage({ id: q.id, slot, severe: [], failed: String(e.message || e) })); }
  if (!fine || dead() || !S.z0) return;
  // then sharpen the first 45 minutes to 2.5 km beside live storms, on devices with power to spare
  c = performance.now(); const GW2 = gridW(region, 2), D2 = { ...D, G: GW2, ...N.binStrikes(GW2, P, t0, NB), radar: new Map(), mot: null, slot: null, hc: D.hc.filter(x => x.b > T && x.a < T + 3600).map(x => ({ ...x, g: N.upsample(x.g, GW, GW2) })) }; await Promise.all(rf.slice(0, 3).map(async ms => { const z = await frame(region, 2, ms, live); if (z) D2.radar.set(ms, z); })); if (dead()) return; c = performance.now();
  const S2 = N.state(D2, b0, N.refine(S.mot, GW, GW2), S.trust); S2.speed = S.speed; const sharp = [0, 1, 2].map(i => { const p = N.predict(D2, S2, LE[i], w); return p && mix(i, GW2.crop(p)); }); postMessage({ id: q.id, slot, sharp, fineMs: Math.round(performance.now() - c) });
} catch (e) { if (!dead()) postMessage({ id: q.id, slot, error: String(e.message || e) }); } };

postMessage({ ready: true });
